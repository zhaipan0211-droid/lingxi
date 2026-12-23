"""执行链路的 mock 测试（模型与执行器都用替身，离线可跑、不开浏览器）。"""
from app.core.db import get_session
from app.models.models import Task
from app.services import executor
from tests.conftest import client


def test_search_movie_runs_to_done_with_note():
    created = client.post("/api/v1/tasks", json={"instruction": "搜索一部热门电影并播放相关视频"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    assert task["status"] == "done"
    assert task["result_note"]
    assert "播放" in task["result_note"]


def test_join_meeting_executes_to_done():
    created = client.post("/api/v1/tasks", json={"instruction": "加入腾讯会议，会议码1234"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    assert task["status"] == "done"
    assert "1234" in task["result_note"]


def test_create_meeting_executes_to_done():
    created = client.post("/api/v1/tasks", json={"instruction": "创建一个腾讯会议"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    assert task["status"] == "done"
    assert "腾讯会议已创建" in task["result_note"]


def test_execute_failure_marks_failed(monkeypatch):
    def boom(task_id, action, params, stage):
        raise executor.ExecuteError("exec_failed", "浏览器执行失败：Boom")

    monkeypatch.setattr("app.api.routes.execute_action", boom)
    created = client.post("/api/v1/tasks", json={"instruction": "搜索一部热门电影并播放相关视频"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    assert task["status"] == "failed"
    assert task["error_code"] == "exec_failed"


def test_stop_when_not_executing_is_409():
    created = client.post("/api/v1/tasks", json={"instruction": "今天天气怎么样"}).json()
    res = client.post(f"/api/v1/tasks/{created['id']}/stop")
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "not_executing"


def test_stop_unknown_task_404():
    res = client.post("/api/v1/tasks/nope/stop")
    assert res.status_code == 404


def test_task_out_has_result_note_field():
    created = client.post("/api/v1/tasks", json={"instruction": "创建一个腾讯会议"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    assert "result_note" in task


def test_request_stop_registry():
    import threading

    ev = threading.Event()
    with executor._LOCK:
        executor.ACTIVE["t1"] = {"stop": ev}
    assert executor.request_stop("t1") is True
    assert ev.is_set()
    assert executor.request_stop("t-none") is False
    with executor._LOCK:
        executor.ACTIVE.pop("t1", None)