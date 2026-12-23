"""Real movie pipeline, history and replay check using an isolated database."""
import os
import secrets
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path
from uuid import uuid4

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
record = root / "docs/evidence/阶段3-3/冒烟记录.md"


def check(directory):
    os.environ.update(LINGXI_WEB="1", LINGXI_DEFAULT_OWNER="smoke-history",
                      LINGXI_PROXY_SECRET=secrets.token_hex(32),
                      LINGXI_DB_PATH=str(Path(directory) / "smoke.db"))
    from fastapi.testclient import TestClient
    from app.main import app
    from app.core.config import settings
    from app.core.db import engine
    from app.services.parser import smoke_metrics

    if settings.FAKE_MODEL or settings.FAKE_EXECUTOR or not settings.MODEL_API_KEY:
        sys.exit("真实模型或执行器未配置，待验")
    metrics = dict(request="-", input=0, output=0, retries=0)
    token = smoke_metrics.set(metrics)
    started = time.monotonic()
    valid = passed = False
    try:
        api = "/api/v1/tasks"
        task_id = uuid4().hex
        body = {"instruction": "星际穿越", "source": "movie"}
        headers = {"x-lingxi-proxy": settings.PROXY_SECRET}
        write = {**headers, "idempotency-key": task_id}
        with TestClient(app) as client:
            created = client.post(api, json=body, headers=write).raise_for_status().json()
            page = client.get(api+"?limit=20", headers=headers).raise_for_status().json()
            row, = page["items"]
            valid = (row["intent"] == {"action": "search_movie", "params": {"movie_name": body["instruction"]}}
                     and row["instruction_digest"] == "任务" and page["total"] == 1)
        engine.dispose()
        with TestClient(app) as client:
            detail = client.get(api+"/"+task_id, headers=headers).raise_for_status().json()
            replay = client.post(api, json=body, headers=write).raise_for_status().json()
            passed = (valid and detail == row and created["id"] == replay["id"] == row["id"] == task_id
                      and replay["status"] == row["status"] == "done"
                      and row["result_note"].startswith("已在浏览器播放："))
    except Exception:
        print("真实任务验证异常，未通过")
    finally:
        smoke_metrics.reset(token)
        engine.dispose()
    if metrics["request"] == "-" or not metrics["input"]:
        sys.exit("未取得真实模型用量，待验")
    stamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    outcome = "通过" if passed else "未通过"
    structure = "合规" if valid else "不合规"
    if not record.exists():
        record.write_text(f"""# 冒烟记录（由 scripts/smoke_history.py 自动生成）
- 产品：灵犀
- 阶段：阶段3-3
- 模型：DeepSeek / {settings.MODEL_NAME}
- 隔离数据库。真实搜片播放后重连数据库，核对同一条列表、详情与幂等响应。

| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
""")
    with record.open("a") as log:
        log.write(f"| {stamp} | 搜片播放 + 历史回查 + 去重 | {metrics['request']} | {metrics['input']} | "
                  f"{metrics['output']} | - | {time.monotonic()-started:.1f}s | {structure} | "
                  f"{metrics['retries']} | {outcome} |\n")
    print("结构", structure, "历史恢复与去重", outcome)
    return passed


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        sys.exit(0 if check(directory) else 1)
