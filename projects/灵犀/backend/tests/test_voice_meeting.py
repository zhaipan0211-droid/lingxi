import io
import wave
from uuid import uuid4

import pytest
from app.core.config import settings
from app.core.db import get_session
from app.models.models import Task
from app.services import commands, executor, meeting
from app.services.asr import transcribe, AsrError
from app.schemas.schemas import Intent
from tests.conftest import client


@pytest.mark.parametrize("command",["不要创建会议","怎么创建会议","退出会议","如果打开会议","取消快速会议","开会吗？"])
def test_no_unrequested_creation(command):
    assert commands.classify(command)[0] != "create_meeting"


def test_command_scope(monkeypatch):
    monkeypatch.setattr(commands,"parse_instruction",lambda text:Intent(action="create_meeting",summary="test"))
    assert commands.parse_web("幫我創建一個騰訊會議。","voice").action=="create_meeting"
    assert commands.parse_web("随便聊聊","voice").action=="unknown"
    assert commands.parse_web("创建腾讯会议","movie").action=="unknown"
    assert commands.parse_web("加入腾讯会议一二三四","voice").action=="unknown"


@pytest.mark.parametrize("value",["加入会议","加入会议 12","加入会议 1234 和 5678","加入会议 12345678901234"])
def test_no_inferred_digits(value):
    assert commands.classify(value)[0]=="missing_code"


def test_local_code_and_dedup(monkeypatch):
    monkeypatch.setattr(settings,"WEB",True)
    monkeypatch.setattr(settings,"PROXY_SECRET",uuid4().hex)
    task_id=uuid4().hex
    headers={"x-lingxi-proxy":settings.PROXY_SECRET,"idempotency-key":task_id}
    url="/api/v1/tasks"
    assert client.post(url,json={"instruction":"加入会议"},headers=headers).json()["error"]["code"]=="missing_code"
    calls=[]
    def parse(value):
        assert "1234" not in value
        return Intent(action="join_meeting",summary="test",params={"meeting_code":"0000"})
    def execute(task,action,params,stage):
        calls.append(params["meeting_code"])
        return "已填好"
    monkeypatch.setattr(commands,"parse_instruction",parse)
    monkeypatch.setattr("app.api.routes.execute_action",execute)
    for _ in range(2):
        r=client.post(url,json={"instruction":"加入腾讯会议，会议号幺二三四"},headers=headers)
        assert r.status_code==201
    assert calls==["1234"]
    details=client.get(url+"/"+task_id,headers=headers).json()
    assert details["intent"]["params"]=={"redacted":True}
    with get_session() as db:
        row=db.get(Task,task_id)
        assert "meeting_code" not in row.intent_json and "幺二三四" not in row.instruction_digest


def test_stop_precedes_fill():
    task=uuid4().hex
    executor.register_action(task)
    assert executor.request_stop(task)
    with pytest.raises(executor.ExecuteError,match="stopped"):
        executor.claim_action(task)
    assert not executor.request_stop(task)


def test_no_late_stop_after_commit():
    task=uuid4().hex
    executor.register_action(task)
    executor.claim_action(task)
    assert not executor.request_stop(task)


def test_existing_meeting_blocks_new_task(monkeypatch):
    monkeypatch.setattr(meeting,"application",lambda:(0,object()))
    monkeypatch.setattr(meeting,"active",lambda app:True)
    with pytest.raises(executor.ExecuteError,match="meeting_busy"):
        meeting.run(uuid4().hex,"create_meeting","")


@pytest.mark.parametrize("filename,mime",[("../file.wav","audio/wav"),("a.webm","audio/mp4"),("b.exe","audio/webm")])
def test_audio_metadata(filename,mime):
    r=client.post("/api/v1/transcribe",files={"file":(filename,b"hello",mime)})
    assert r.status_code==422 and r.json()["error"]["code"]=="bad_audio"


def test_size_and_duration(monkeypatch):
    monkeypatch.setattr(settings,"FAKE_ASR",False)
    buf=io.BytesIO()
    with wave.open(buf,"wb") as f:
        f.setparams((1,2,16000,0,"NONE","NONE"))
        f.writeframes(bytes(33*32000))
    for media,ext,reason in [(buf.getvalue(),"wav","audio_too_long"),(buf.getvalue(),"webm","bad_audio"),(b"not media","mp4","bad_audio")]:
        with pytest.raises(AsrError,match=reason):
            transcribe(media,ext)
