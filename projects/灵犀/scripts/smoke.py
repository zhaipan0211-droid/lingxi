#!/usr/bin/env python3
"""真实模型冒烟脚本：跑"真实输入 → DeepSeek → 结构校验 → 落库"链路。

每次真实调用一行，自动追加 docs/evidence/<阶段>/冒烟记录.md（不得手填）。
样例结果另存 样例待打分.md 交产品经理打分（D2 定标准）。
不写 Key、不写完整用户内容。

用法：cd projects/灵犀 && backend/.venv/bin/python scripts/smoke.py 阶段2-1
"""
import json
import sys
import time
from datetime import datetime
from pathlib import Path

PRODUCT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PRODUCT_DIR / "backend"))

from app.core.config import settings  # noqa: E402
from app.core.db import get_session, init_db  # noqa: E402
from app.models.models import Task  # noqa: E402
from app.services import parser  # noqa: E402

SAMPLES = [
    "搜索一部热门电影并播放相关视频",
    "帮我搜一下流浪地球并播放",
    "加入腾讯会议，会议码1234",
    "进腾讯会议 5678",
    "创建一个腾讯会议",
    "今天天气怎么样",
]

TRACKS = [
    ("搜索一部热门电影并播放相关视频", "场景一"),
    ("帮我搜一下流浪地球并播放", "场景一变体"),
    ("加入腾讯会议，会议码1234", "场景二加会"),
    ("进腾讯会议 5678", "场景二加会变体"),
    ("创建一个腾讯会议", "场景二建会"),
    ("今天天气怎么样", "未知兜底"),
]


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    stage = args[0] if args else "阶段2-1"
    execute_real = "--execute" in sys.argv
    evidence_dir = PRODUCT_DIR / "docs" / "evidence" / stage
    evidence_dir.mkdir(parents=True, exist_ok=True)
    record_path = evidence_dir / "冒烟记录.md"
    samples_path = evidence_dir / "样例待打分.md"

    if settings.FAKE_MODEL:
        print("LINGXI_FAKE_MODEL=1 时不允许跑真实冒烟（不能用 mock 冒充真实验证）")
        return 1
    if not settings.MODEL_API_KEY:
        print("未配置 MODEL_API_KEY，不跑冒烟、不造记录（如实待验）")
        return 1

    init_db()
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    header_needed = not record_path.exists()
    with record_path.open("a", encoding="utf-8") as f:
        if header_needed:
            f.write("# 冒烟记录（冒烟脚本自动写入，不得手填）\n")
            f.write(f"- 产品：灵犀\n- 阶段：{stage}\n")
            f.write(f"- 模型：DeepSeek / {settings.MODEL_NAME}\n")
            f.write(f"- 写入时间：{now}\n\n")
            f.write("| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |\n")
            f.write("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n")

    sample_lines = [f"# 样例待打分（D2 定标准用）\n\n- 生成时间：{now}\n- 模型：DeepSeek / {settings.MODEL_NAME}\n"]
    passed = 0

    for instruction, track in TRACKS:
        attempts = 0
        intent = None
        req_id = "-"
        usage_in = usage_out = 0
        t0 = time.time()
        status_note = "首测合规"
        result = "失败"
        try:
            last_err = None
            for attempt in range(settings.MODEL_MAX_RETRIES + 1):
                attempts = attempt + 1
                try:
                    from openai import OpenAI

                    client = OpenAI(
                        api_key=settings.MODEL_API_KEY,
                        base_url=settings.MODEL_BASE_URL,
                        timeout=settings.MODEL_TIMEOUT_SECONDS,
                    )
                    resp = client.chat.completions.create(
                        model=settings.MODEL_NAME,
                        messages=[
                            {"role": "system", "content": parser.load_system_prompt()},
                            {"role": "user", "content": instruction},
                        ],
                        temperature=0,
                    )
                    req_id = getattr(resp, "id", "-") or "-"
                    if getattr(resp, "usage", None):
                        usage_in = resp.usage.prompt_tokens or 0
                        usage_out = resp.usage.completion_tokens or 0
                    raw = resp.choices[0].message.content or ""
                    intent = parser.normalize_intent(parser.extract_json(raw))
                    if attempts > 1:
                        status_note = "重试后合规"
                    break
                except Exception as exc:  # noqa: BLE001
                    last_err = exc
                    intent = None
            if intent is None:
                raise last_err or RuntimeError("parse failed")
        except Exception:  # noqa: BLE001
            intent = None
        elapsed = round(time.time() - t0, 1)

        if intent is not None:
            # 落库：真实输入 → 真实模型 → 持久化
            session = get_session()
            try:
                task = Task(
                    owner_id=settings.DEFAULT_OWNER,
                    instruction_digest=instruction[:200],
                    intent_json=intent.model_dump_json(),
                    status="parsed",
                )
                session.add(task)
                session.commit()
                task_id = task.id
            finally:
                session.close()
            exec_note = ""
            result = "通过"
            if execute_real and intent.action in ("search_movie", "join_meeting", "create_meeting"):
                # 真实执行链路：确定性工具动手（浏览器/腾讯会议）
                from app.services.executor import ExecuteError, execute_action, end_meeting

                try:
                    exec_note = execute_action(task_id, intent.action, intent.params, stage)
                    if intent.action == "create_meeting":
                        time.sleep(2)
                        end_meeting()  # 冒烟自清理：看完就散会
                        exec_note += "（冒烟已自动散会）"
                except ExecuteError as exc:
                    exec_note = exc.note or exc.code
                    result = "失败"
                except Exception as exc:  # noqa: BLE001
                    exec_note = f"执行异常：{type(exc).__name__}"
                    result = "失败"
            if result == "通过":
                passed += 1
            sample_lines.append(
                f"\n## 样例：{track}\n- 输入：{instruction}\n- 系统理解：**{intent.summary}**"
                f"（动作 `{intent.action}`，参数 `{json.dumps(intent.params, ensure_ascii=False)}`）\n"
                f"- 任务号：{task_id}\n"
                + (f"- 执行结果：{exec_note}\n" if exec_note else "")
                + "- 请打分（1-3 分）：能否接受？ ___\n"
            )
        else:
            sample_lines.append(f"\n## 样例：{track}\n- 输入：{instruction}\n- 解析失败，请知悉\n")

        ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        elapsed = round(time.time() - t0, 1)  # 含执行时间
        chain = f"意图解析+执行·{track}" if (execute_real and intent and intent.action in ("search_movie", "join_meeting", "create_meeting")) else f"意图解析·{track}"
        with record_path.open("a", encoding="utf-8") as f:
            f.write(
                f"| {ts} | {chain} | {req_id} | {usage_in} | {usage_out} | - | {elapsed}s | "
                f"{status_note} | {attempts - 1} | {result} |\n"
            )
        print(f"[{result}] {track}: {instruction}")

    samples_path.write_text("\n".join(sample_lines) + "\n", encoding="utf-8")

    # 语音链路真实冒烟（2-4）：macOS TTS 合成 → 本机 whisper 真转写
    if execute_real and not settings.FAKE_ASR:
        import subprocess
        import tempfile

        tts_text = "搜索一部热门电影并播放相关视频"
        with tempfile.NamedTemporaryFile(suffix=".aiff", delete=False) as f:
            aiff = f.name
        subprocess.run(["say", "-v", "Tingting", tts_text, "-o", aiff], check=True)
        with open(aiff, "rb") as fh:
            audio = fh.read()
        t0 = time.time()
        ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        try:
            from app.services.asr import transcribe

            got = transcribe(audio)
            ok = ("电影" in got or "電影" in got) and "播放" in got
            result = "通过" if ok else "瑕疵待打分"
            note = got
        except Exception as exc:  # noqa: BLE001
            result = "失败"
            note = f"{type(exc).__name__}"
        elapsed = round(time.time() - t0, 1)
        with record_path.open("a", encoding="utf-8") as f:
            f.write(
                f"| {ts} | 语音转文字（TTS→whisper） | - | - | - | - | {elapsed}s | - | 0 | {result} |\n"
            )
        sample_lines.append(f"\n## 样例：语音转文字\n- TTS 原文：{tts_text}\n- whisper 听写：{note}\n- 请打分（1-3 分）：能否接受？ ___\n")
        samples_path.write_text("\n".join(sample_lines) + "\n", encoding="utf-8")
        print(f"[{result}] 语音转文字: {note}")
    print(f"\n完成：{passed}/{len(TRACKS)} 通过。记录已写入 {record_path}")
    print(f"样例已写入 {samples_path}，请产品经理逐条打分。")
    return 0 if passed == len(TRACKS) else 1


if __name__ == "__main__":
    sys.exit(main())