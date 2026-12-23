"""解析器纯函数单测：宽容抽取、强校验、失败路径。"""
import pytest

from app.schemas.schemas import Intent
from app.services import parser
from app.services.parser import ParseError, extract_json, fake_parse, normalize_intent


def test_extract_json_plain():
    assert extract_json('{"action": "unknown", "params": {}, "summary": "x"}')["action"] == "unknown"


def test_extract_json_with_fence_and_prefix():
    text = '好的，解析如下：\n```json\n{"action": "search_movie", "params": {"movie_name": "流浪地球"}, "summary": "搜片"}\n```'
    data = extract_json(text)
    assert data["action"] == "search_movie"


def test_extract_json_no_json_raises():
    with pytest.raises(ParseError):
        extract_json("抱歉，我不明白")


def test_normalize_join_meeting_strips_non_digits():
    intent = normalize_intent(
        {"action": "join_meeting", "params": {"meeting_code": "12 3-4"}, "summary": "入会"}
    )
    assert intent.params["meeting_code"] == "1234"


def test_normalize_rejects_unknown_action():
    with pytest.raises(Exception):
        normalize_intent({"action": "play_music", "params": {}, "summary": "x"})


def test_fake_parse_variants():
    assert fake_parse("搜个电影看看").action == "search_movie"
    assert fake_parse("加入腾讯会议，会议码1234").params["meeting_code"] == "1234"
    assert fake_parse("创建一个腾讯会议").action == "create_meeting"
    assert fake_parse("随便聊聊").action == "unknown"


def test_parse_failed_after_retries(monkeypatch):
    """模型持续输出垃圾 → 有限重试后 ParseError。"""
    monkeypatch.setattr(parser.settings, "FAKE_MODEL", False)
    monkeypatch.setattr(parser.settings, "MODEL_MAX_RETRIES", 1)
    monkeypatch.setattr(parser, "_call_model", lambda _: "完全不是 JSON")
    with pytest.raises(ParseError):
        parser.parse_instruction("搜索电影")


def test_intent_schema_pattern():
    assert Intent(action="search_movie", params={}, summary="搜").action == "search_movie"