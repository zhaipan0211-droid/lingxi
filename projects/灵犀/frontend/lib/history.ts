import { type Task, finished } from "./api";
import { result } from "./status";
export const filters = {
  all: "全部",
  active: "进行中",
  movie: "搜片",
  meeting: "会议",
} as const;
export type Filter = keyof typeof filters;
export function options(view?: string, limit?: string) {
  const filter: Filter =
    typeof view === "string" && Object.hasOwn(filters, view)
      ? (view as Filter)
      : "all";
  const size =
    typeof limit === "string" && /^(20|40|60|80|100)$/.test(limit)
      ? Number(limit)
      : 20;
  return { filter, size };
}
export function locationFor(filter: Filter, size: number) {
  return "/history?view=" + filter + "&limit=" + size;
}
export function pick(items: Task[], filter: Filter) {
  return items.filter(
    (t) =>
      filter === "all" ||
      (filter === "active" && !finished(t)) ||
      (filter === "movie" && t.intent?.action === "search_movie") ||
      (filter === "meeting" && t.intent?.action.endsWith("_meeting")),
  );
}
export function groupTitle(task: Task, now: Date) {
  if (!finished(task)) return "进行中";
  const day = new Date(task.created_at);
  if (day.toDateString() === now.toDateString()) return "今天";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day.toDateString() === yesterday.toDateString()) return "昨天";
  return day.getMonth() + 1 + " 月 " + day.getDate() + " 日";
}
export function groupRows(items: Task[], now: Date) {
  const groups = new Map<string, Task[]>();
  for (const t of items) {
    const label = groupTitle(t, now);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(t);
  }
  const rows = [...groups];
  const index = rows.findIndex(([label]) => label === "进行中");
  if (index > 0) rows.unshift(...rows.splice(index, 1));
  return rows;
}
export function summary(t: Task) {
  const kind = t.intent?.action;
  const movie = kind === "search_movie";
  const join = kind === "join_meeting";
  const title = movie
    ? t.intent?.params.movie_name || "热门电影"
    : join
      ? "加入腾讯会议"
      : kind === "create_meeting"
        ? "创建腾讯会议"
        : kind === "unknown"
          ? "未识别的指令"
          : "灵犀任务";
  if (t.status === "done") {
    const video = result(t.result_note);
    return {
      title,
      tone: "ok",
      badge: "已完成",
      note: movie
        ? video.title || video.message
        : join
          ? "已填号，需手动加入"
          : "已打开会中窗口",
    };
  }
  if (t.status === "failed") {
    if (t.error_code === "stopped")
      return { title, tone: "muted", badge: "已停止", note: "已停止本次操作" };
    if (t.error_code === "interrupted")
      return {
        title,
        tone: "bad",
        badge: "已中断",
        note: "请在 Mac 核对",
      };
    return {
      title,
      tone: "bad",
      badge: "未完成",
      note: movie ? "没能打开视频" : kind ? "请在 Mac 上核对" : "未能理解指令",
    };
  }
  if (finished(t))
    return { title, tone: "muted", badge: "未听懂", note: "未执行任何操作" };
  return {
    title,
    tone: "live-task",
    badge: "进行中",
    note:
      t.status === "pending"
        ? "已收到任务"
        : t.status === "parsing"
          ? "正在理解指令"
          : t.status === "parsed"
            ? "准备执行"
            : movie
              ? "正在 Mac 上搜片"
              : join
                ? "正在填写会议号"
                : "正在创建会议",
  };
}
