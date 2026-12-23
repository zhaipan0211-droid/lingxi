from uuid import uuid4

from app.core.config import settings
from app.services import parser, executor
from app.schemas.schemas import Intent
from tests.conftest import client


def test_create_replay_and_conflict():
    headers = {"idempotency-key": uuid4().hex}
    payload = {"instruction": "播放电影"}
    first = client.post("/api/v1/tasks", headers=headers, json=payload)
    replay = client.post("/api/v1/tasks", headers=headers, json=payload)
    assert first.json()["id"] == replay.json()["id"] == headers["idempotency-key"]
    assert replay.json()["status"] == "done"
    conflict = client.post("/api/v1/tasks",headers=headers,json={"instruction":"另一部"})
    assert conflict.status_code == 409


def test_owner_scope(monkeypatch):
    task = client.post("/api/v1/tasks",json={"instruction":"电影"}).json()
    monkeypatch.setattr(settings,"DEFAULT_OWNER","another")
    path = "/api/v1/tasks/" + task["id"]
    assert client.get(path).status_code == client.post(path + "/stop").status_code == 404


def test_reject_non_movie(monkeypatch):
    for action,params in [("create_meeting",{}),("search_movie",{"movie_name":[]})]:
        monkeypatch.setattr(parser, "parse_instruction", lambda _: Intent(action=action,params=params,summary="test"))
        assert parser.parse_movie("任意内容").action == "unknown"


def test_private_entrance(monkeypatch):
    secret = uuid4().hex
    monkeypatch.setattr(settings, "PROXY_SECRET", secret)
    monkeypatch.setattr(settings, "MOVIE_ONLY", True)
    headers = {"x-lingxi-proxy": secret}
    assert client.get("/api/v1/health").status_code == 403
    assert client.get("/api/v1/tasks",headers=headers).status_code == 404
    assert client.post("/api/v1/transcribe",headers=headers).status_code == 404
    task = client.post("/api/v1/tasks",json={"instruction":"片名"},headers=headers).json()
    response = client.get("/api/v1/tasks/"+task["id"],headers=headers)
    assert response.json()["instruction_digest"] == "搜片"


def test_stop_survives_worker_registration(monkeypatch,tmp_path):
    import pytest
    monkeypatch.setattr(settings, "FAKE_EXECUTOR",False)
    task = uuid4().hex
    executor.register_movie(task)
    assert executor.request_stop(task)
    with pytest.raises(executor.ExecuteError,match="stopped"):
        executor.execute_search_movie(task,"",tmp_path)
    assert not executor.request_stop(task)
