"""pytest 共享夹具：离线可跑（LINGXI_FAKE_MODEL=1），数据库用临时文件。"""
import os
import tempfile

os.environ["LINGXI_FAKE_MODEL"] = "1"
os.environ["LINGXI_FAKE_EXECUTOR"] = "1"
os.environ["LINGXI_FAKE_ASR"] = "1"
os.environ["MODEL_API_KEY"] = "fake-for-test"
os.environ.setdefault("LINGXI_DB_PATH", os.path.join(tempfile.mkdtemp(prefix="lingxi-test-"), "test.db"))

from fastapi.testclient import TestClient  # noqa: E402

from app.core.db import init_db  # noqa: E402
from app.main import app  # noqa: E402

init_db()
client = TestClient(app)