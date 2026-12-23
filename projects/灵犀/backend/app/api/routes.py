"""API 路由：任务提交（提交+轮询）、查询、健康检查。错误统一 {"error":{"code","message"}}。"""
import json
import re
from threading import Lock
from datetime import datetime, timedelta, timezone

from sqlalchemy.exc import IntegrityError
from fastapi import Header, APIRouter, BackgroundTasks, Request, HTTPException, Query

from app.core.config import settings
from app.core.db import get_session
from app.models.models import AuditLog, Task
from app.schemas.schemas import TaskCreate, TaskCreated, TaskList, TaskOut
from app.services.executor import ExecuteError, execute_action, request_stop, register_action, forget_action
from app.services.parser import ParseError, parse_instruction, parse_movie

from app.services.commands import classify, parse_web, public_intent

router = APIRouter(prefix="/api/v1")

STALE_SECONDS = 120
STAGES_DIR = "阶段2-3"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def cutoff() -> str:
    return (datetime.now(timezone.utc) - timedelta(days=settings.TASK_RETENTION_DAYS)).isoformat(
        timespec="seconds"
    )


def visible(task: Task | None) -> bool:
    return bool(task and task.owner_id == settings.DEFAULT_OWNER and
                (not settings.WEB or task.created_at >= cutoff()))


def display_text(value):
    if not isinstance(value,str):
        return ""
    # The movie title is the only free-form field shown in history.
    return re.sub(r"(?:\d[ -]?){6,}", "••••", value[:200])


def web_fields(intent, note, status):
    # Rebuild an allowlisted response even for older rows. Never forward summaries,
    # meeting parameters, stack traces or raw user instructions from SQLite.
    if not isinstance(intent,dict):
        return None, None
    action = intent.get("action")
    if action in ("join_meeting","create_meeting"):
        return {"action":action,"params":{"redacted":True}}, (
            ("会议号已填好" if action=="join_meeting" else "已检测到腾讯会议会中窗口")
            if status=="done" else None)
    if action=="search_movie":
        params=intent.get("params")
        name=display_text(params.get("movie_name")) if isinstance(params,dict) else ""
        result = (display_text(note) if status=="done" and note and
                  note.startswith(("已在浏览器播放：","已打开视频：")) else None)
        return {"action":action,"params":{"movie_name":name}}, result
    return {"action":"unknown","params":{}}, None


def task_to_out(task: Task) -> TaskOut:
    intent = json.loads(task.intent_json) if task.intent_json else None
    note = task.result_note
    if settings.WEB:
        intent, note = web_fields(intent, note, task.status)
    return TaskOut(
        id=task.id,
        status=task.status,
        instruction_digest="任务" if settings.WEB else ("搜片" if settings.MOVIE_ONLY else task.instruction_digest),
        intent=intent,
        error_code=task.error_code,
        result_note=note,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def audit(task_id: str | None, action: str, result: str) -> None:
    session = get_session()
    try:
        session.add(AuditLog(task_id=task_id, action=action, result=result))
        session.commit()
    finally:
        session.close()


# The local launcher runs one process. A slow but live task must not be
# labelled interrupted simply because a user opened history after two minutes.
_active: set[str] = set()
_active_lock = Lock()


def run_pipeline(task_id: str, instruction: str, source: str = "text") -> None:
    with _active_lock:
        if task_id in _active:
            return
        _active.add(task_id)
    try:
        _run_pipeline(task_id, instruction, source)
    finally:
        with _active_lock:
            _active.discard(task_id)


def _run_pipeline(task_id: str, instruction: str, source: str) -> None:
    """后台链路：解析（pending→parsing→parsed）→ 执行（executing→done|failed）。"""
    session = get_session()
    try:
        task = session.get(Task, task_id)
        if task is None or task.status != "pending":
            return
        task.status = "parsing"
        task.updated_at = _now()
        session.commit()
        try:
            if settings.WEB:
                intent = parse_web(instruction, source)
            else:
                intent = parse_movie(instruction) if settings.MOVIE_ONLY else parse_instruction(instruction)
            execution_params = intent.params
            if settings.WEB:
                intent = public_intent(intent)
            task.status = "parsed"
            task.intent_json = intent.model_dump_json()
            task.error_code = None
            audit(task_id, "model_parse", "ok")
        except ParseError as exc:
            task.status = "failed"
            task.error_code = exc.code
            task.result_note = (
                "我没听懂这句话，换个说法试试（例：搜索一部热门电影并播放）"
                if exc.code in ("no_json", "bad_json", "parse_failed")
                else "模型暂时忙，稍后再试"
            )
            audit(task_id, "model_parse", "fail")
            task.updated_at = _now()
            session.commit()
            return
        task.updated_at = _now()
        session.commit()
    finally:
        session.close()

    # 执行层（确定性代码；2-2 只接 search_movie）
    session = get_session()
    try:
        task = session.get(Task, task_id)
        if task is None:
            return
        intent = json.loads(task.intent_json) if task.intent_json else {}
        action = intent.get("action", "unknown")
        params = execution_params
        if action in ("search_movie", "join_meeting", "create_meeting"):
            register_action(task_id)
            task.status = "executing"
            task.updated_at = _now()
            session.commit()
            try:
                note = execute_action(task_id, action, params, STAGES_DIR)
                task.status = "done"
                task.result_note = note
                audit(task_id, "execute", "ok")
            except ExecuteError as exc:
                task.status = "failed"
                task.error_code = exc.code
                task.result_note = exc.note or None
                audit(task_id, "execute", "fail" if exc.code != "stopped" else "stopped")
            finally:
                forget_action(task_id)
        else:
            note = execute_action(task_id, action, params, STAGES_DIR)
            task.result_note = note
            audit(task_id, "execute", "skipped")
        task.updated_at = _now()
        session.commit()
    finally:
        session.close()


def recover_if_stale(task: Task) -> None:
    """进程重启后解析/执行中断的任务：超时未完成置 failed(interrupted)，状态可恢复。"""
    if task.status == "parsed":
        # Unknown is a valid, terminal "nothing executed" result.
        if not task.intent_json or json.loads(task.intent_json).get("action") == "unknown":
            return
    elif task.status not in ("pending", "parsing", "executing"):
        return
    try:
        updated = datetime.fromisoformat(task.updated_at)
    except ValueError:
        return
    age = (datetime.now(timezone.utc) - updated).total_seconds()
    if age > STALE_SECONDS:
        with _active_lock:
            if task.id in _active:
                return
        task.status = "failed"
        task.error_code = "interrupted"
        task.updated_at = _now()


@router.get("/health")
def health() -> dict:
    return {"status": "ok"}


@router.post("/transcribe", openapi_extra={"requestBody":{"required":True,"content":{"multipart/form-data":{"schema":{"type":"object","required":["file"],"properties":{"file":{"type":"string","format":"binary"}}}}}}})
async def transcribe_audio(request: Request) -> dict:
    from starlette.concurrency import run_in_threadpool
    from app.services.asr import AsrError, transcribe
    from app.services.audio_upload import read_audio
    try:
        data,ext = await read_audio(request)
        text = await run_in_threadpool(transcribe,data,ext)
    except AsrError as exc:
        raise HTTPException(status_code=422, detail={"code":exc.code,"message":exc.note or "没听清"}) from None
    return {"text": text}


@router.post("/tasks", response_model=TaskCreated, status_code=201)
def create_task(
    payload: TaskCreate, background_tasks: BackgroundTasks,
    idempotency_key: str | None = Header(default=None, pattern=r"^[0-9a-f]{32}$"),
) -> TaskCreated:
    instruction = payload.instruction.strip()
    if settings.WEB and classify(instruction)[0] == "missing_code":
        raise HTTPException(422, detail={"code":"missing_code","message":"请补充会议号"})
    if not instruction:
        raise HTTPException(status_code=422, detail={"code": "invalid_input", "message": "指令不能为空"})
    session = get_session()
    try:
        digest = instruction[:200]
        if idempotency_key or settings.WEB:
            from hashlib import sha256
            digest = sha256((payload.source + ":" + instruction).encode()).hexdigest()
        task = Task(owner_id=settings.DEFAULT_OWNER, instruction_digest=digest, status="pending")
        if idempotency_key:
            task.id = idempotency_key
        session.add(task)
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            previous = session.get(Task, idempotency_key) if idempotency_key else None
            if previous and previous.owner_id == settings.DEFAULT_OWNER and previous.instruction_digest == digest:
                return TaskCreated(id=previous.id, status=previous.status, created_at=previous.created_at)
            raise HTTPException(409, detail={"code": "conflict", "message": "标识已使用"})
        audit(task.id, "task_create", "ok")
        out = TaskCreated(id=task.id, status="pending", created_at=task.created_at)
    finally:
        session.close()
    background_tasks.add_task(run_pipeline, out.id, instruction,payload.source)
    return out


@router.post("/tasks/{task_id}/stop")
def stop_task(task_id: str) -> dict:
    session = get_session()
    try:
        task = session.get(Task, task_id)
        if not visible(task):
            raise HTTPException(status_code=404, detail={"code": "not_found", "message": "任务不存在"})
        if task.status != "executing":
            raise HTTPException(status_code=409, detail={"code": "not_executing", "message": "任务不在执行中"})
        if not request_stop(task_id):
            raise HTTPException(409, detail={"code": "not_executing", "message": "请重新查询状态"})
        # Only the worker can confirm that its browser context has stopped.
        audit(task_id, "stop", "requested")
        return {"id": task.id, "status": task.status}
    finally:
        session.close()


@router.get("/tasks/{task_id}", response_model=TaskOut)
def get_task(task_id: str) -> TaskOut:
    session = get_session()
    try:
        task = session.get(Task, task_id)
        if not visible(task):
            raise HTTPException(status_code=404, detail={"code": "not_found", "message": "任务不存在"})
        recover_if_stale(task)
        session.commit()
        return task_to_out(task)
    finally:
        session.close()


@router.get("/tasks", response_model=TaskList)
def list_tasks(limit: int = Query(20, ge=1, le=100)) -> TaskList:
    since = cutoff()
    session = get_session()
    try:
        rows = (
            session.query(Task)
            .filter(Task.owner_id == settings.DEFAULT_OWNER, Task.created_at >= since)
            .order_by(Task.created_at.desc(), Task.id.desc())
            .limit(limit)
            .all()
        )
        for t in rows:
            recover_if_stale(t)
        session.commit()
        items = [task_to_out(t) for t in rows]
        return TaskList(items=items, total=len(items))
    finally:
        session.close()