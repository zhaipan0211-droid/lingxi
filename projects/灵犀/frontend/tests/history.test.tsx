// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { historySchema, type Task } from "../lib/api";
import { groupRows, pick, options, summary, locationFor } from "../lib/history";
import Progress from "../components/progress";
vi.mock("../components/orb", () => ({ default: () => null }));
import HistoryPanel from "../components/history";

const date = "2026-12-23T12:00:00+08:00";
const movie: Task = {
  id: "a".repeat(32),
  status: "done",
  created_at: date,
  updated_at: date,
  result_note: null,
  error_code: null,
  intent: { action: "search_movie", params: { movie_name: "测试片" } },
};
const meeting: Task = {
  ...movie,
  id: "b".repeat(32),
  intent: { action: "join_meeting", params: { redacted: true } },
};
const live: Task = { ...movie, id: "c".repeat(32), status: "executing" };
const full = () => Response.json({ items: [movie, meeting], total: 2 });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
it("按本地日历分组，在进行中置顶并区分会议、搜片", () => {
  const now = new Date(2026, 11, 23, 12);
  const yesterday = {
    ...meeting,
    created_at: new Date(2026, 11, 22, 23).toISOString(),
  };
  const items = [{ ...movie, created_at: now.toISOString() }, yesterday, live];
  expect(groupRows(items, now).map(([day]) => day)).toEqual([
    "进行中",
    "今天",
    "昨天",
  ]);
  expect(pick(items, "meeting")).toEqual([yesterday]);
  expect(pick(items, "movie")).toHaveLength(2);
  expect(pick(items, "active")).toEqual([live]);
  expect(summary(meeting).note).toContain("需手动加入");
  expect(
    summary({ ...live, status: "failed", error_code: "stopped" }).badge,
  ).toBe("已停止");
});
it("返回地址只保留合法分类和分页", () => {
  expect(options("__proto__", "21")).toEqual({ filter: "all", size: 20 });
  const { filter, size } = options("movie", "40");
  expect(locationFor(filter, size)).toBe("/history?view=movie&limit=40");
});
it("拒绝重复、缺项和带有号码的响应", () => {
  for (const items of [
    [movie, movie],
    [movie],
    [
      movie,
      {
        ...meeting,
        intent: { action: "join_meeting", params: { meeting_code: "example" } },
      },
    ],
  ])
    expect(historySchema.safeParse({ items, total: 2 }).success).toBe(false);
});
it("无历史时引导发指令", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ items: [], total: 0 })),
  );
  render(<HistoryPanel filter="all" size={20} />);
  expect((await screen.findByText("回首页发指令")).getAttribute("href")).toBe(
    "/",
  );
});
it("断网保留列表，重连回查，撤销授权后清空", async () => {
  const fetcher = vi
    .fn()
    .mockImplementationOnce(full)
    .mockImplementationOnce(full)
    .mockImplementation(() => Response.json({}, { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  render(<HistoryPanel filter="movie" size={20} />);
  await screen.findByText("测试片");
  fireEvent(window, new Event("offline"));
  expect(screen.getByText("测试片")).toBeTruthy();
  fireEvent(window, new Event("online"));
  await waitFor(() => expect(screen.queryByText("网络已断开")).toBeNull());
  fireEvent(window, new StorageEvent("storage", { key: "lx-update" }));
  await screen.findByText("访问受限");
  expect(screen.queryByText("测试片")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it("后台暂停，返回前台只读查询，筛选空态可以清除", async () => {
  const fetcher = vi.fn(full);
  vi.stubGlobal("fetch", fetcher);
  render(<HistoryPanel filter="active" size={20} />);
  await screen.findByText("没有进行中的任务");
  const hidden = vi.spyOn(document, "hidden", "get");
  try {
    hidden.mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    expect(fetcher).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(screen.getByText("查看全部").getAttribute("href")).toContain(
      "view=all",
    );
  } finally {
    hidden.mockRestore();
  }
});

it("回看加会记录显示执行时间和结果，避免引导加入其他会议", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(meeting)),
  );
  render(<Progress id={meeting.id} uncertain={false} reviewing />);
  await screen.findByText("当时仅填写会议号，未自动入会");
  expect(document.querySelector("time")?.getAttribute("datetime")).toBe(date);
  expect(screen.queryByText(/请在 Mac 上点/)).toBeNull();
});
