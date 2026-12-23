import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app.api import routes
from app.core.config import settings
from app.core.db import get_session
from app.models.models import Task
from tests.conftest import client

base = "/api/v1/tasks"


@pytest.fixture
def auth(monkeypatch):
    monkeypatch.setattr(settings, "DEFAULT_OWNER", uuid4().hex)
    monkeypatch.setattr(settings, "WEB", True)
    monkeypatch.setattr(settings, "PROXY_SECRET", uuid4().hex)
    return {"x-lingxi-proxy": settings.PROXY_SECRET}


def add(action="join_meeting", status="done", days=0, owner=None):
    stamp = (datetime.now(timezone.utc) - timedelta(days=days, minutes=5)).isoformat(timespec="seconds")
    params = {"movie_name": "电影 123 456 789", "meeting_code": "123456789"}
    task = Task(owner_id=owner or settings.DEFAULT_OWNER, status=status,
                instruction_digest="private", created_at=stamp, updated_at=stamp,
                intent_json=json.dumps({"action": action, "summary": "private", "params": params}),
                result_note="已打开视频：123456789")
    with get_session() as db:
        db.add(task)
        db.commit()
        return task.id


def test_history_is_private(auth):
    assert client.get(base).status_code == 403
    for hidden in [add(days=31), add(owner="other")]:
        assert client.get(base+"/"+hidden, headers=auth).status_code == 404
        assert client.post(base+"/"+hidden+"/stop", headers=auth).status_code == 404
    assert client.get(base, headers=auth).json() == {"items": [], "total": 0}


def test_history_order_and_bounds(auth):
    older = add(days=29)
    newer = add(days=1)
    assert [r["id"] for r in client.get(base, headers=auth).json()["items"]] == [newer, older]
    page = client.get(base+"?limit=1", headers=auth).json()
    assert page["total"] == 1 and page["items"][0]["id"] == newer
    for size in (0, 101):
        assert client.get(f"{base}?limit={size}", headers=auth).status_code == 422


def test_history_sanitizes_legacy_rows(auth):
    meeting = add()
    add("search_movie")
    for path in [base, base+"/"+meeting]:
        response = client.get(path, headers=auth)
        assert response.status_code == 200
        for sensitive in ("meeting_code", "private", "123456789", "123 456 789"):
            assert sensitive not in response.text
    assert response.json()["intent"]["params"] == {"redacted": True}


def test_recovery_is_persistent_and_does_not_replay(auth):
    interrupted = add(status="parsed")
    unknown = add("unknown", "parsed")
    live = add(status="executing")
    routes._active.add(live)
    try:
        rows = {t["id"]: t for t in client.get(base, headers=auth).json()["items"]}
        assert rows[unknown]["status"] == "parsed"
        assert rows[live]["status"] == "executing"
        assert rows[interrupted]["error_code"] == "interrupted"
        routes.run_pipeline(interrupted, "test")
        with get_session() as db:
            assert db.get(Task, interrupted).status == "failed"
    finally:
        routes._active.discard(live)
