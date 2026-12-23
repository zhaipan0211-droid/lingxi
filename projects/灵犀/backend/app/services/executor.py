"""执行器：把结构化意图变成确定性动作（本阶段只有 search_movie）。

- search_movie：Playwright 驱动 Chrome 打开 B 站搜索并点开视频播放
- 其余动作留到 2-3；紧急停止：任务级 stop 标记，在下一个动作前收手
权限边界（声明第 3 节）：只打开网页、点视频；不登录、不互动、不发内容。
实现要点：Playwright 同步驱动一个进程只能起一个——全局单例浏览器，
每次任务开一个独立窗口（上下文），完成后窗口留着给产品经理看效果。
"""
import threading
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote, urljoin, urlparse


from app.core.config import settings

PRODUCT_DIR = Path(__file__).resolve().parents[3]
EVIDENCE_DIR = PRODUCT_DIR / "docs" / "evidence"

_MOVIES = ThreadPoolExecutor(max_workers=1, thread_name_prefix="movie")
ACTIVE: dict[str, dict] = {}
_LOCK = threading.Lock()
_PW = None
_BROWSER = None
_KEEP_CONTEXTS: list = []  # 保活：播放窗口留给产品经理看，不随任务结束关闭


class ExecuteError(Exception):
    def __init__(self, code: str, note: str = ""):
        super().__init__(code)
        self.code = code
        self.note = note


def request_stop(task_id: str) -> bool:
    """标记紧急停止；执行器在下一个动作前收手。"""
    with _LOCK:
        entry = ACTIVE.get(task_id)
        if not entry:
            return False
        entry["stop"].set()
        return True


def claim_action(task_id: str) -> None:
    """Commit one non-reversible step, or honor a prior stop under the same lock."""
    with _LOCK:
        entry = ACTIVE.pop(task_id, None)
        if not entry or entry["stop"].is_set():
            raise ExecuteError("stopped", "已停止")


def _stopped(task_id: str) -> bool:
    with _LOCK:
        entry = ACTIVE.get(task_id)
        return bool(entry and entry["stop"].is_set())


def _get_browser():
    """全局单例浏览器（Playwright 同步 API 限制：一个进程一个驱动）。"""
    global _PW, _BROWSER
    if _BROWSER is not None and _BROWSER.is_connected():
        return _BROWSER
    from playwright.sync_api import sync_playwright

    if _PW is None:
        _PW = sync_playwright().start()
    _BROWSER = _PW.chromium.launch(channel="chrome", headless=False)
    return _BROWSER


def execute_search_movie(task_id: str, movie_name: str, shot_dir: Path) -> str:
    """搜电影并播放；返回给产品经理看的一句话结果。失败自动清理重开一次（D3）。"""
    if settings.FAKE_EXECUTOR:
        return f"（测试替身，未真开浏览器）搜索并播放：{movie_name or '热门电影'}"

    register_movie(task_id)
    try:
        return _MOVIES.submit(_run_movie, task_id, movie_name, shot_dir).result()
    finally:
        forget_movie(task_id)


def register_action(task_id: str) -> None:
    with _LOCK:
        ACTIVE.setdefault(task_id, {"stop": threading.Event()})


def forget_action(task_id: str) -> None:
    with _LOCK:
        ACTIVE.pop(task_id, None)


# Backward-compatible names for 3-1 callers.
register_movie = register_action
forget_movie = forget_action


def _check_stop(task_id: str) -> None:
    if _stopped(task_id):
        raise ExecuteError("stopped", "已停止")


def _run_movie(task_id: str, name: str, shot_dir: Path) -> str:
    for attempt in range(2):
        _check_stop(task_id)
        ctx = None
        try:
            ctx = _get_browser().new_context(viewport={"width": 1280, "height": 800})
            note = _search_movie_once(ctx, task_id, name or "热门电影", shot_dir)
            # Stop and success compete for the same final handoff.
            with _LOCK:
                if ACTIVE[task_id]["stop"].is_set():
                    raise ExecuteError("stopped", "已停止")
                ACTIVE.pop(task_id)
            _KEEP_CONTEXTS.append(ctx)
            return note
        except Exception:
            if ctx:
                try:
                    ctx.close()
                except Exception:
                    pass
            _check_stop(task_id)
            if attempt:
                raise ExecuteError("exec_failed", "未能打开视频，请稍后再试") from None
    raise ExecuteError("exec_failed")


def _search_movie_once(ctx, task_id: str, keyword: str, shot_dir: Path) -> str:
    def check():
        _check_stop(task_id)

    def wait_until(predicate, seconds):
        for _ in range(seconds * 5):
            check()
            if predicate():
                return True
            page.wait_for_timeout(200)
        return False

    check()
    page = ctx.new_page()
    page.set_default_timeout(3000)
    check()
    page.goto("https://search.bilibili.com/all?keyword=" + quote(keyword, safe=""),
              timeout=8000, wait_until="commit")
    link = page.locator('a[href*="/video/BV"]:visible').first
    if not wait_until(link.is_visible, 10):
        raise ExecuteError("exec_failed")
    if not settings.MOVIE_ONLY:
        shot_dir.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(shot_dir / f"执行-{task_id}-01-搜索结果.png"))
    target = urljoin(page.url, link.get_attribute("href") or "")
    url = urlparse(target)
    if url.scheme != "https" or url.hostname != "www.bilibili.com" or not url.path.startswith("/video/BV"):
        raise ExecuteError("exec_failed")
    check()
    page.goto(target, wait_until="commit", timeout=8000)
    video = page.locator("video").first
    if not wait_until(video.is_visible, 10):
        raise ExecuteError("exec_failed")
    check()
    title = page.title().replace("_哔哩哔哩_bilibili", "").replace("-哔哩哔哩_bilibili", "").strip()
    if not title:
        raise ExecuteError("exec_failed")
    # A freshly inserted player may still be autoplaying. A blind toggle
    # during startup can pause it. Request play only if it remains paused.
    wait_until(lambda: video.evaluate("v => v.readyState >= 2"), 4)
    check()
    start = video.evaluate("v => v.currentTime")

    def advanced():
        return video.evaluate("v => !v.paused && v.currentTime", timeout=1200) > start + 1.5

    # Only use the normal close button of the optional sign-in prompt.
    # Never submit credentials, alter the page or dismiss other dialogs.
    close = page.locator(".bili-mini-close-icon:visible, .bpx-login-close:visible").first
    wait_until(lambda: close.is_visible() or advanced(), 3)
    check()
    if close.is_visible():
        try:
            close.click(timeout=1200)
        except Exception:
            pass
        page.wait_for_timeout(350)
    check()
    playing = advanced()
    if not playing:
        check()
        if video.evaluate("v => v.paused && !v.ended"):
            try:
                check()
                page.locator(".bpx-player-ctrl-play").first.click(timeout=1200)
            except ExecuteError:
                raise
            except Exception:
                pass
        playing = wait_until(advanced, 6)
    check()
    if not settings.MOVIE_ONLY:
        page.screenshot(path=str(shot_dir / f"执行-{task_id}-02-播放中.png"))
    return ("已在浏览器播放：" if playing else "已打开视频：") + title[:185]


def execute_action(task_id: str, action: str, params: dict, stage: str) -> str:
    """按动作分发；未接的动作不执行、不报错，给产品经理说清。"""
    shot_dir = EVIDENCE_DIR / stage
    if action == "search_movie":
        return execute_search_movie(task_id, str(params.get("movie_name", "")), shot_dir)
    if settings.WEB and action in ("join_meeting", "create_meeting"):
        if settings.FAKE_EXECUTOR:
            return "会议号已填好" if action == "join_meeting" else "已检测到腾讯会议会中窗口"
        from app.services.meeting import run
        return run(task_id, action, params.get("meeting_code",""))
    if action == "join_meeting":
        return execute_join_meeting(task_id, str(params.get("meeting_code", "")), shot_dir)
    if action == "create_meeting":
        return execute_create_meeting(task_id, shot_dir)
    return "我没听懂这句话，换个说法试试（例：搜索一部热门电影并播放）"


# ---------- 腾讯会议（2-3）：窗口坐标 + 模拟点击；窗口位置实时读取，壁纸/拖动不影响 ----------

WEEMET_LAYOUT = {  # 相对窗口左上角的偏移，基准窗口 720x480（经 2025-12-23 实测校准）
    "join_tile": (200, 128),    # 加入会议
    "quick_tile": (307, 128),   # 快速会议
    "code_input": (440, 201),   # 加会弹窗的会议号输入框
    "join_confirm": (543, 410), # 加会弹窗的"加入会议"按钮
    "end_meeting": (1170, 737), # 会议中右下角"结束会议"
    "end_confirm": (444, 247),  # "结束这场会议？"确认框的"结束会议"
}


def _wemeet_window() -> tuple[int, int, int, int]:
    import subprocess
    import time

    for _ in range(20):  # 等腾讯会议窗口就绪（应用可能刚被唤起）
        out = subprocess.run(
            ["osascript", "-e", 'tell application "System Events" to tell process "TencentMeeting" to get {position, size} of window 1'],
            capture_output=True, text=True,
        ).stdout.strip()
        try:
            x0, y0, w, h = [int(v) for v in out.replace(", ", ",").split(",")]
            return x0, y0, w, h
        except ValueError:
            time.sleep(0.5)
    raise ExecuteError("exec_failed", "腾讯会议窗口没找到（应用没起来？）")


def _abs_point(name: str) -> tuple[int, int]:
    x0, y0, w, h = _wemeet_window()
    ox, oy = WEEMET_LAYOUT[name]
    return x0 + int(ox * w / 720), y0 + int(oy * h / 480)


def _click(x: int, y: int) -> None:
    import time
    from Quartz import (CGEventCreateMouseEvent, CGEventPost, kCGEventLeftMouseDown,
                        kCGEventLeftMouseUp, kCGHIDEventTap, kCGMouseButtonLeft)

    for kind in (kCGEventLeftMouseDown, kCGEventLeftMouseUp):
        CGEventPost(kCGHIDEventTap, CGEventCreateMouseEvent(None, kind, (float(x), float(y)), kCGMouseButtonLeft))
        time.sleep(0.08)


def _press_esc() -> None:
    import time
    from Quartz import CGEventCreateKeyboardEvent, CGEventPost, kCGEventKeyDown, kCGEventKeyUp, kCGHIDEventTap

    for kind in (kCGEventKeyDown, kCGEventKeyUp):
        CGEventPost(kCGHIDEventTap, CGEventCreateKeyboardEvent(None, 53, kind == kCGEventKeyDown))
        time.sleep(0.05)


def _paste_text(text: str) -> None:
    import subprocess, time
    from Quartz import (CGEventCreateKeyboardEvent, CGEventPost, CGEventSetFlags,
                        kCGEventKeyDown, kCGEventKeyUp, kCGHIDEventTap, kCGEventFlagMaskCommand)

    subprocess.run(["pbcopy"], input=text.encode(), check=True)
    for kind in (kCGEventKeyDown, kCGEventKeyUp):
        ev = CGEventCreateKeyboardEvent(None, 9, kind == kCGEventKeyDown)  # v
        CGEventSetFlags(ev, kCGEventFlagMaskCommand)
        CGEventPost(kCGHIDEventTap, ev)
        time.sleep(0.05)


def _wemeet_shot(shot_dir: Path, name: str) -> None:
    import subprocess

    shot_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run(["screencapture", "-x", str(shot_dir / name)], check=False)


def _activate_wemeet() -> None:
    import subprocess, time

    subprocess.run(["open", "-a", "TencentMeeting"], check=False)  # activate 唤不醒无窗口状态，open -a 可以
    time.sleep(2)


def execute_join_meeting(task_id: str, meeting_code: str, shot_dir: Path) -> str:
    """打开腾讯会议加会窗口并填好会议号；到"点加入即可入会"为止（演示口径）。"""
    if settings.FAKE_EXECUTOR:
        return f"（测试替身）加会窗口已开，会议号 {meeting_code} 已填好"
    import time

    _activate_wemeet()
    _press_esc()
    time.sleep(0.5)
    _click(*_abs_point("join_tile"))
    time.sleep(2)
    _click(*_abs_point("code_input"))
    time.sleep(0.5)
    _paste_text(meeting_code)
    time.sleep(1)
    _wemeet_shot(shot_dir, f"执行-{task_id}-加会窗口已填号.png")
    return f"加会窗口已开，会议号 {meeting_code} 已填好，点「加入会议」即可入会"


def execute_create_meeting(task_id: str, shot_dir: Path) -> str:
    """点「快速会议」创建并开启腾讯会议。"""
    if settings.FAKE_EXECUTOR:
        return "（测试替身）腾讯会议已创建并开启"
    import time

    _activate_wemeet()
    _press_esc()
    time.sleep(0.5)
    _click(*_abs_point("quick_tile"))
    time.sleep(8)  # 等入会
    _wemeet_shot(shot_dir, f"执行-{task_id}-会议已创建.png")
    return "腾讯会议已创建并开启（会议窗口在你电脑上）"


def end_meeting() -> str:
    """收掉会议（冒烟后/紧急收拾用）。"""
    if settings.FAKE_EXECUTOR:
        return "（测试替身）会议已结束"
    import time

    _activate_wemeet()
    _click(*_abs_point("end_meeting"))
    time.sleep(2)
    _click(*_abs_point("end_confirm"))
    time.sleep(2)
    return "会议已结束"