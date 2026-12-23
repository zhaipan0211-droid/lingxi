"""意图解析服务：真实模型（DeepSeek 兼容接口）+ 规则替身。

模型只负责"一句话 → 结构化意图 JSON"；执行由确定性代码完成（2-2/2-3）。
输出经过宽容抽取 + Pydantic 强校验，失败有限重试。
"""
from contextvars import ContextVar
import json
import re
from pathlib import Path

from app.core.config import settings
from app.schemas.schemas import Intent

PROMPT_PATH = Path(__file__).parent / "prompts" / "intent_system.md"


class ParseError(Exception):
    def __init__(self, code: str = "parse_failed"):
        super().__init__(code)
        self.code = code


def load_system_prompt() -> str:
    return PROMPT_PATH.read_text(encoding="utf-8")


def extract_json(text: str) -> dict:
    """宽容抽取：兼容 Markdown 围栏、前后缀文字；只取第一个完整 JSON 对象。"""
    candidate = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", candidate, re.S)
    if fence:
        candidate = fence.group(1)
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ParseError("no_json")
    try:
        data = json.loads(candidate[start : end + 1])
    except json.JSONDecodeError as exc:
        raise ParseError("bad_json") from exc
    if not isinstance(data, dict):
        raise ParseError("bad_json")
    return data


def normalize_intent(data: dict) -> Intent:
    """规范化后交给 Pydantic 强校验。"""
    payload = dict(data)
    params = payload.get("params") or {}
    if not isinstance(params, dict):
        params = {}
    action = payload.get("action", "unknown")
    if action == "join_meeting":
        code = re.sub(r"\D", "", str(params.get("meeting_code", "")))
        params = {"meeting_code": code}
    payload["params"] = params
    payload.setdefault("summary", "未知指令")
    return Intent.model_validate(payload)


def fake_parse(instruction: str) -> Intent:
    """规则替身：测试/重启检查用，输出与真实模型同一结构。"""
    text = instruction.strip()
    code_match = re.search(r"(\d[\d\s-]{2,})", text)
    code = re.sub(r"\D", "", code_match.group(1)) if code_match else ""
    if "电影" in text or "播放" in text or "看片" in text:
        return Intent(action="search_movie", params={"movie_name": ""}, summary="搜索电影并播放")
    if "会议" in text and ("创建" in text or "发起" in text or "开个会" in text):
        return Intent(action="create_meeting", params={}, summary="创建腾讯会议")
    if "会议" in text and ("加入" in text or "进" in text or code):
        return Intent(action="join_meeting", params={"meeting_code": code}, summary=f"加入腾讯会议{code}")
    return Intent(action="unknown", params={}, summary="未知指令")


# Only the explicit smoke runner opts in. Never capture input or model content.
smoke_metrics: ContextVar[dict | None] = ContextVar("smoke_metrics", default=None)


def _call_model(instruction: str) -> str:
    from openai import OpenAI

    if not settings.MODEL_API_KEY:
        raise ParseError("no_api_key")
    client = OpenAI(
        api_key=settings.MODEL_API_KEY,
        base_url=settings.MODEL_BASE_URL,
        timeout=settings.MODEL_TIMEOUT_SECONDS,
        max_retries=0,
    )
    resp = client.chat.completions.create(
        model=settings.MODEL_NAME,
        messages=[
            {"role": "system", "content": load_system_prompt()},
            {"role": "user", "content": instruction},
        ],
        temperature=0,
    )
    metrics = smoke_metrics.get()
    if metrics is not None:
        metrics["request"] = resp.id
        metrics["input"] += resp.usage.prompt_tokens
        metrics["output"] += resp.usage.completion_tokens
    return resp.choices[0].message.content or ""


def parse_instruction(instruction: str) -> Intent:
    """解析指令；SDK 初始化失败、超时、格式错误都归入 ParseError，有限重试。"""
    if settings.FAKE_MODEL:
        return fake_parse(instruction)

    last_error: ParseError = ParseError("parse_failed")
    for attempt in range(settings.MODEL_MAX_RETRIES + 1):
        metrics = smoke_metrics.get()
        if metrics is not None:
            metrics["retries"] = attempt
        try:
            raw = _call_model(instruction)
            data = extract_json(raw)
            return normalize_intent(data)
        except ParseError as exc:
            last_error = exc
        except Exception as exc:  # SDK 初始化失败、网络、超时等
            last_error = ParseError("model_unavailable" if "api_key" in str(exc).lower() else "model_error")
    raise last_error

def parse_movie(instruction: str) -> Intent:
    intent = parse_instruction(f"搜索电影《{instruction}》并播放相关视频")
    name = intent.params.get("movie_name")
    if intent.action != "search_movie" or not isinstance(name, str) or len(name) > 500:
        return Intent(action="unknown", params={}, summary="请提供片名")
    return Intent(action="search_movie", params={"movie_name": name.strip()}, summary="搜片")
