"""Restrict desktop actions to explicit commands. The model never supplies a meeting number."""
import re
import unicodedata
from app.schemas.schemas import Intent
from app.services.parser import parse_instruction, parse_movie

NUM = str.maketrans("零〇一幺二两兩三四五六七八九","00112223456789")
MEETING = re.compile("会议|會議|入会|加会|开会|入會|加會|開會|腾讯会|騰訊會|会议号")
JOIN = re.compile("加入|进入|入会|进会|加会|参加|进腾讯|加腾讯|会议[号码]|参加")
CREATE = re.compile(r"^(?:你好|灵犀|请|麻烦|帮我|给我|我要|我想|想要|现在|马上|一下|去|在腾讯会议)*"
                    r"(?:快速会议|(?:创建|新建|开启|发起|召开|开|建)(?:一下|一个|个|一场|场|新的|一次|新|腾讯|快速|视频|线上|腾讯视频)*会议|开会)(?:吧|一下|谢谢)?$")
NEGATE = re.compile("不要|不想|不用|禁止|取消|别|停止|如何|怎么|能否|关闭|结束|退出|示例|测试一下怎么|如果|不需要")
DIGITS = re.compile(r"[0-9](?:[\s,，、.。-]*[0-9])*")


def clean(text):
    return unicodedata.normalize("NFKC", text).translate(str.maketrans("會議創騰訊開進號碼發啟個幫請與場","会议创腾讯开进号码发启个帮请与场"))


def classify(text):
    plain = re.sub(r"[\s,，。.!！、:：]", "", clean(text))
    if NEGATE.search(plain):
        return "unknown", ""
    if CREATE.fullmatch(plain):
        return "create_meeting", ""
    if MEETING.search(plain):
        if not JOIN.search(plain) or re.search("密码|口令|创建|发起",plain):
            return "unknown", ""
        groups = DIGITS.findall(clean(text).translate(NUM))
        numbers = [re.sub("[^0-9]", "", group) for group in groups]
        numbers = [n for n in numbers if len(n)>=2]
        if len(numbers)!=1 or not 4 <= len(numbers[0]) <= 12:
            return "missing_code", ""
        return "join_meeting", numbers[0]
    if "会议" in plain or re.fullmatch("[0-9-]+",plain):
        return "unknown",""
    return "search_movie", ""


def parse_web(text, source="text"):
    action, number = classify(text)
    unknown = Intent(action="unknown",params={},summary="需要补充指令")
    if source=="movie" and action!="search_movie":
        return unknown
    if action in ("join_meeting","create_meeting"):
        # Keep every digit on the Mac. Validate the action against a known template.
        canonical = "加入腾讯会议" if number else "创建一个腾讯会议"
        parsed = parse_instruction(canonical)
        if parsed.action != action:
            return unknown
        return Intent(action=action,params={"meeting_code":number} if number else {},
                      summary="加入会议" if number else "创建会议")
    if action != "search_movie":
        return unknown
    if source=="movie" or (source=="text" and not re.search("播放|看片|电影|搜|帮我|打开|想看|请|给我|天气|什么|[?？]",text)):
        return parse_movie(text)
    parsed = parse_instruction(text)
    if parsed.action!="search_movie":
        return unknown
    name = parsed.params.get("movie_name")
    if not isinstance(name,str) or len(name)>120 or MEETING.search(name):
        return unknown
    return Intent(action="search_movie",params={"movie_name":name.strip()},summary="搜片")


def public_intent(intent):
    if intent.action in ("join_meeting","create_meeting"):
        return intent.model_copy(update={"params":{"redacted":True}})
    return intent
