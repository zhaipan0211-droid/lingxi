import { Task } from "./api";

export function describe(t: Task) {
  const meeting = t.intent?.action.endsWith("_meeting");
  const join = t.intent?.action === "join_meeting";
  switch (t.status) {
    case "pending":
      return "已收到任务";
    case "parsing":
      return "正在理解指令";
    case "parsed":
      return t.intent?.action === "unknown"
        ? "没听懂，请换个说法"
        : meeting
          ? "准备打开腾讯会议"
          : "准备在 Mac 上搜索";
    case "executing":
      return meeting
        ? join
          ? "正在准备加入会议"
          : "正在创建会议"
        : "正在 Mac 上搜片";
    case "done":
      return meeting ? (join ? "会议号已填好" : "会议已创建") : "任务已完成";
    case "failed":
      if (
        meeting &&
        t.error_code !== "stopped" &&
        t.error_code !== "interrupted"
      )
        return "请在 Mac 上核对";
      return t.error_code === "stopped"
        ? "任务已停止"
        : t.error_code === "interrupted"
          ? "任务已中断"
          : t.error_code === "exec_failed"
            ? "没能打开视频"
            : "没能理解指令";
  }
}
export function result(note: string | null) {
  const played = note?.startsWith("已在浏览器播放：");
  const opened = note?.startsWith("已打开视频：");
  return {
    title: played || opened ? note?.split("：").slice(1).join("：") : "",
    message: played
      ? "已在 Mac 上开始播放"
      : opened
        ? "已打开视频，请在 Mac 上确认播放"
        : "请在 Mac 上核对结果",
  };
}

const hints: Record<string, string> = {
  meeting_busy: "腾讯会议正在使用中，请先处理当前会议。",
  meeting_layout: "请将腾讯会议首页恢复为默认窗口大小后再试。",
  meeting_home: "请确认腾讯会议已登录并回到首页，再试一次。",
  meeting_unconfirmed: "还没检测到会中窗口，请先核对，避免重复建会。",
  close_join: "请先关闭 Mac 上已有的加会窗口，避免覆盖已填内容。",
  fill_failed: "未能核对会议号，请在 Mac 上检查后再加入。",
  permissions: "请在 Mac 系统设置中检查辅助功能权限。",
  interrupted: "请先在 Mac 上核对，再决定是否重试。",
  stopped: "已停止本次操作，可以发起新任务。",
};
export function taskHint(t: Task, uncertain: boolean) {
  const action = t.intent?.action;
  if (t.status === "failed")
    return (
      hints[t.error_code ?? ""] ??
      (action === "search_movie"
        ? "请返回首页，修改片名后重试"
        : "请检查网络或换个说法再试。")
    );
  if (action === "unknown")
    return "可以说「创建一个腾讯会议」或「播放星际穿越」。";
  if (uncertain) return "任务可能仍在执行，请勿重复提交。";
  if (t.status === "executing")
    return action === "join_meeting"
      ? "正在打开腾讯会议并填写号码"
      : action === "create_meeting"
        ? "正在打开腾讯会议并检查窗口"
        : "正在查找并打开相关视频";
  return "正在准备执行";
}
