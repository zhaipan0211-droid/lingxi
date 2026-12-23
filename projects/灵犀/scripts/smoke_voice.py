"""3-2: synthesize a public test phrase locally, verify the live ASR endpoint,
then run the real intent parser. Never invoke a meeting or log command text."""
import sys
import tempfile
import time
import subprocess
from datetime import datetime
from pathlib import Path

import requests

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))

from app.core.config import settings
from app.services.commands import parse_web
from app.services.parser import smoke_metrics

record = root / "docs/evidence/阶段3-2/冒烟记录.md"
site = "http://127.0.0.1:3131"
cases = [
    ("搜片", "帮我播放电影星际穿越", "webm", "search_movie", {"movie_name":"星际穿越"}),
    ("加会", "加入腾讯会议，会议号是，一二三，四五六，七八九", "mp4", "join_meeting",
     {"meeting_code":"".join(map(str,range(1,10)))}),
    ("建会", "创建一个腾讯会议", "webm", "create_meeting", {}),
]


def audio(phrase, fmt):
    with tempfile.TemporaryDirectory() as temp:
        raw = Path(temp) / "sample.aiff"
        target = Path(temp) / ("sample." + fmt)
        subprocess.run(["say", "-v", "Tingting", "-o", str(raw), phrase], check=True, timeout=15)
        codec = "aac" if fmt == "mp4" else "libopus"
        subprocess.run(["ffmpeg","-loglevel","error","-i",str(raw),"-ar","48000","-ac","1",
                        "-c:a",codec,str(target)], check=True,timeout=15)
        return target.read_bytes()


def check(label, phrase, fmt, action, params):
    data=audio(phrase,fmt)
    started=time.monotonic()
    response=requests.post(site+"/api/v1/transcribe",headers={"Origin":site},
                           files={"file":("sample."+fmt,data,"audio/"+fmt)},timeout=60)
    if not response.ok:
        print(label, "录音验证失败", response.status_code)
        return False
    metrics = dict(request="-",input=0,output=0,retries=0)
    state=smoke_metrics.set(metrics)
    valid=False
    try:
        intent=parse_web(response.json()["text"],"voice")
        valid=intent.action==action and intent.params==params
    except Exception:
        print(label,"解析未通过")
    finally:
        smoke_metrics.reset(state)
    if metrics["request"]=="-" or not metrics["input"]:
        print(label,"未取得真实模型用量，待验")
        return False
    stamp=datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    check_result="合规" if valid else "不合规"
    outcome="通过" if valid else "未通过"
    if not record.exists():
        record.write_text(f"""# 冒烟记录（由 scripts/smoke_voice.py 自动生成）
- 产品：灵犀
- 阶段：阶段3-2
- 模型：DeepSeek / {settings.MODEL_NAME}
- 输入：合成普通话 → 正式转写接口 → 本机 Whisper → 真实模型解析和本地参数核验。此脚本不执行桌面动作。

| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
""")
    with record.open("a") as f:
        f.write(f"| {stamp} | {fmt} 语音{label} | {metrics['request']} | {metrics['input']} | "
                f"{metrics['output']} | - | {time.monotonic()-started:.1f}s | {check_result} | "
                f"{metrics['retries']} | {outcome} |\n")
    print(label,fmt,outcome,flush=True)
    return valid


if __name__=="__main__":
    if settings.FAKE_ASR or settings.FAKE_MODEL or not settings.MODEL_API_KEY:
        sys.exit("模型未配置，待验")
    sys.exit(0 if all([check(*case) for case in cases]) else 1)
