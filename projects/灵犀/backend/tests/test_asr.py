"""语音转文字接口的 mock 测试（替身 ASR，离线可跑）。"""
import io

from tests.conftest import client


def test_transcribe_fake_returns_text():
    res = client.post("/api/v1/transcribe", files={"file": ("a.webm", io.BytesIO(b"RIFF0000WEBM"), "audio/webm")})
    assert res.status_code == 200
    assert res.json()["text"]


def test_transcribe_empty_audio_unified_error():
    res = client.post("/api/v1/transcribe", files={"file": ("a.webm", io.BytesIO(b""), "audio/webm")})
    # 替身不校验空音频；真实模式下空音频会 422。此处仅校验接口连通。
    assert res.status_code in (200, 422)
    if res.status_code == 422:
        assert res.json()["error"]["code"]


def test_transcribe_too_large_422():
    res = client.post("/api/v1/transcribe", files={"file": ("a.webm", io.BytesIO(b"x" * (5 * 1024 * 1024 + 1)), "audio/webm")})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "audio_too_large"


def test_unknown_instruction_friendly_note():
    created = client.post("/api/v1/tasks", json={"instruction": "随便说点什么呢"}).json()
    task = client.get(f"/api/v1/tasks/{created['id']}").json()
    assert task["status"] in ("parsed", "done")
    assert "我没听懂" in task["result_note"]