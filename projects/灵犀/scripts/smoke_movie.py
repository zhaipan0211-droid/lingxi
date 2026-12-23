"""Real movie check. Run from the product directory with backend/.venv/bin/python."""
import os
import sys
import time
import uuid
from datetime import datetime
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
os.environ["LINGXI_MOVIE_ONLY"] = "1"

from app.services.parser import parse_movie, smoke_metrics
from app.services.executor import execute_action
from app.core.config import settings


def main():
    if settings.FAKE_MODEL or settings.FAKE_EXECUTOR or not settings.MODEL_API_KEY:
        sys.exit("真实模型或执行器未配置，待验")
    record = root / "docs/evidence/阶段3-1/冒烟记录.md"
    metrics = dict(request="-", input=0, output=0, retries=0)
    token = smoke_metrics.set(metrics)
    started = time.monotonic()
    valid = played = False
    try:
        intent = parse_movie("星际穿越")
        valid = intent.action == "search_movie" and intent.params == {"movie_name": "星际穿越"}
        if valid:
            note = execute_action(uuid.uuid4().hex, intent.action, intent.params, "阶段3-1")
            played = note.startswith("已在浏览器播放：")
    except Exception:
        print("调用或执行未通过")
    finally:
        smoke_metrics.reset(token)
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    result = "通过" if played else "未通过"
    check = "合规" if valid else "未通过"
    if not record.exists():
        record.write_text(f"""# 冒烟记录（脚本自动写入）
- 产品：灵犀
- 阶段：阶段3-1
- 模型：DeepSeek / {settings.MODEL_NAME}

| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
""")
    with record.open("a") as log:
        log.write(f"| {now} | 片名解析 + 浏览器播放进度 | {metrics['request']} | {metrics['input']} | "
                  f"{metrics['output']} | - | {time.monotonic()-started:.1f}s | {check} | {metrics['retries']} | {result} |\n")
    print("片名解析",check,"播放进度",result)
    return 0 if played else 1


if __name__ == "__main__":
    sys.exit(main())
