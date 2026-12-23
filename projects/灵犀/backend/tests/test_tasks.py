"""任务链路的 mock 测试（替身模型，离线可跑）。"""
from tests.conftest import client


def test_create_task_returns_201_and_pending():
    res = client.post("/api/v1/tasks", json={"instruction": "搜索一部热门电影并播放相关视频"})
    assert res.status_code == 201
    body = res.json()
    assert body["id"]
    assert body["status"] == "pending"


def test_poll_task_parsed_with_search_movie_intent():
    created = client.post("/api/v1/tasks", json={"instruction": "搜索一部热门电影并播放相关视频"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    # 2-2 起 search_movie 会一路走到 done（替身执行）
    assert task["status"] == "done"
    assert task["intent"]["action"] == "search_movie"
    assert task["intent"]["summary"]


def test_join_meeting_meeting_code_digits_only():
    created = client.post("/api/v1/tasks", json={"instruction": "加入腾讯会议，会议码 12-34 56"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    # 2-3 起 join_meeting 一路走到 done（替身执行）
    assert task["status"] == "done"
    assert task["intent"]["action"] == "join_meeting"
    assert task["intent"]["params"]["meeting_code"] == "123456"


def test_empty_instruction_unified_error():
    res = client.post("/api/v1/tasks", json={"instruction": ""})
    assert res.status_code == 422
    body = res.json()
    assert body["error"]["code"] == "invalid_input"
    assert body["error"]["message"]


def test_unknown_instruction_parses_without_crash():
    created = client.post("/api/v1/tasks", json={"instruction": "今天天气怎么样"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    assert task["status"] == "parsed"
    assert task["intent"]["action"] == "unknown"


def test_get_missing_task_404_unified_error():
    res = client.get("/api/v1/tasks/nonexistent-id")
    assert res.status_code == 404
    body = res.json()
    assert body["error"]["code"] == "not_found"


def test_list_tasks_returns_recent():
    client.post("/api/v1/tasks", json={"instruction": "创建一个腾讯会议"})
    res = client.get("/api/v1/tasks?limit=5")
    assert res.status_code == 200
    body = res.json()
    assert body["total"] >= 1
    assert all("instruction_digest" in item for item in body["items"])


def test_create_meeting_action():
    created = client.post("/api/v1/tasks", json={"instruction": "帮我创建一个腾讯会议"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    assert task["intent"]["action"] == "create_meeting"