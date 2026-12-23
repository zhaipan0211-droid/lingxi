"""TencentMeeting on macOS. Only inspect this app. No screenshots or clipboard on disk."""
import re
import subprocess
import threading
import time

from app.services.executor import ExecuteError, _check_stop, _click, claim_action

_gate = threading.Lock()


def attr(element, name):
    import ApplicationServices as ax
    return ax.AXUIElementCopyAttributeValue(element, "AX" + name, None)[1]


def find(app, marker, role=None):
    for window in attr(app, "Windows") or []:
        for element in attr(window, "Children") or []:
            if marker in str(attr(element, "Identifier")) and (not role or attr(element, "Role") == role):
                return window, element
    return None


def active(app):
    return bool(find(app, "InMeetingLayoutContainerQtView") or find(app, "inmeeting_revision"))


def code_field(app):
    return find(app, "meeting_code", "AXTextField")


def application():
    import ApplicationServices as ax
    from AppKit import NSWorkspace
    if not ax.AXIsProcessTrusted():
        raise ExecuteError("permissions")
    for app in NSWorkspace.sharedWorkspace().runningApplications():
        path = app.executableURL()
        if path and str(path.path()).endswith("/TencentMeeting.app/Contents/MacOS/TencentMeeting"):
            pid = app.processIdentifier()
            return pid, ax.AXUIElementCreateApplication(pid)
    return None


def windows(pid):
    import Quartz as q
    return [w for w in q.CGWindowListCopyWindowInfo(
        q.kCGWindowListOptionOnScreenOnly | q.kCGWindowListExcludeDesktopElements, 0
    ) if w.get("kCGWindowOwnerPID") == pid and w.get("kCGWindowLayer") == 0]


def home_target(pid, label):
    # The two home tiles are rendered as a single custom AXGroup. Accept only
    # the calibrated layout, and verify the hit at its current screen position.
    visible = windows(pid)
    for w in visible:
        box = w["kCGWindowBounds"]
        if (box["Width"],box["Height"]) != (720,480):
            continue
        x = {"加入会议":140, "快速会议":253}[label]
        return w["kCGWindowNumber"], dict(box), (int(box["X"])+x, int(box["Y"])+119)
    raise ExecuteError("meeting_layout" if any(w["kCGWindowBounds"]["Width"]>=500 for w in visible) else "meeting_home")


def safe_click(pid, app, target, task_id, commit):
    from AppKit import NSWorkspace
    wid, box, point = target
    current = windows(pid)
    if (not current or current[0]["kCGWindowNumber"] != wid or
        dict(current[0]["kCGWindowBounds"]) != box or active(app) or code_field(app)
        or NSWorkspace.sharedWorkspace().frontmostApplication().processIdentifier()!=pid):
        raise ExecuteError("meeting_home")
    import ApplicationServices as ax
    system = ax.AXUIElementCreateSystemWide()
    err, hit = ax.AXUIElementCopyElementAtPosition(system,*point,None)
    if (err or not hit or ax.AXUIElementGetPid(hit,None)[1]!=pid or
        attr(hit,"Role")!="AXGroup" or "home" not in str(attr(hit,"Identifier")) or
        "NXQtViewRoot" not in str(attr(hit,"Identifier"))):
        raise ExecuteError("meeting_home")
    _check_stop(task_id)
    if commit:
        claim_action(task_id)
    _click(*point)


def run(task_id, action, code):
    import ApplicationServices as ax
    if not _gate.acquire(blocking=False):
        raise ExecuteError("meeting_busy")
    def pause(seconds):
        until = time.monotonic()+seconds
        while time.monotonic()<until:
            _check_stop(task_id)
            time.sleep(.08)
    try:
        joining = action == "join_meeting"
        if joining and not re.fullmatch("[0-9]{4,12}",code):
            raise ExecuteError("invalid_code")
        existing = application()
        if existing and active(existing[1]):
            raise ExecuteError("meeting_busy")
        # Allow the first task poll and emergency stop before taking focus.
        pause(1.75)
        subprocess.run(["open","-a","TencentMeeting"],timeout=5,check=True,capture_output=True)
        pause(.7)
        current = application()
        if not current:
            raise ExecuteError("meeting_home")
        pid, app = current
        if active(app):
            raise ExecuteError("meeting_busy")
        field = code_field(app)
        if field and not joining:
            raise ExecuteError("close_join")
        if not field:
            if not find(app,"HomeMeetingListWidget"):
                raise ExecuteError("meeting_home")
            for attempt in range(8):
                try:
                    target = home_target(pid,"加入会议" if joining else "快速会议")
                    break
                except ExecuteError as exc:
                    if exc.code != "meeting_home" or attempt==7:
                        raise
                    pause(.2)
            safe_click(pid,app,target,task_id,not joining)
        if joining:
            for _ in range(40):
                pause(.12)
                field = code_field(app)
                if field:
                    break
            if not field or active(app):
                raise ExecuteError("meeting_home")
            _, control = field
            if attr(control,"Value"):
                raise ExecuteError("close_join")
            claim_action(task_id)
            if ax.AXUIElementSetAttributeValue(control,"AXValue",code) != 0:
                raise ExecuteError("fill_failed")
            time.sleep(.25)
            if re.sub(r"\D","",str(attr(control,"Value"))) != code:
                raise ExecuteError("fill_failed")
            return "会议号已填好，请在 Mac 上点「加入会议」"
        for _ in range(55):
            time.sleep(.25)
            if active(app):
                return "已检测到腾讯会议会中窗口"
        raise ExecuteError("meeting_unconfirmed")
    except ExecuteError:
        raise
    except Exception:
        raise ExecuteError("meeting_home") from None
    finally:
        _gate.release()
