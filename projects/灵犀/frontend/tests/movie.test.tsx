// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { detail, finished, getTask, stopTask } from "../lib/api";
import { describe as headline, result } from "../lib/status";
import Search from "../components/search";
import Progress from "../components/progress";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../components/orb", () => ({ default: () => null }));
const id = "a".repeat(32);
const time = "2026-12-23T08:00:00Z";
const executing = {
  id,
  created_at: time,
  updated_at: time,
  status: "executing",
  result_note: null,
  error_code: null,
  intent: { action: "search_movie", params: { movie_name: "星际穿越" } },
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
  sessionStorage.clear();
});

describe("任务状态", () => {
  it("不能把打开写成播放", () => {
    expect(result("已打开视频：例").message).not.toContain("开始播放");
    expect(result("已在浏览器播放：标题：副标题").title).toBe("标题：副标题");
    expect(result(null).message).toContain("核对");
  });
  it("未知意图停止轮询", () => {
    const t = detail.parse({
      ...executing,
      status: "parsed",
      intent: { action: "unknown", params: {} },
    });
    expect(finished(t)).toBe(true);
    expect(headline(t)).toContain("换个说法");
  });
  it("拒绝畸形响应和未支持动作", () => {
    for (const patch of [
      { status: "other" },
      { created_at: "bad" },
      { intent: null },
      { intent: { action: "join_meeting", params: {} } },
    ]) {
      expect(detail.safeParse({ ...executing, ...patch }).success).toBe(false);
    }
  });
  it("停止成功必须来自终态", async () => {
    const fetcher = vi.fn(async () => Response.json(executing));
    vi.stubGlobal("fetch", fetcher);
    render(<Progress id={id} uncertain={false} />);
    fireEvent.click(await screen.findByText("紧急停止"));
    await screen.findByText("正在停止…");
    expect(screen.queryByText("任务已停止")).toBeNull();
    fetcher.mockImplementation(async () =>
      Response.json({ ...executing, status: "failed", error_code: "stopped" }),
    );
    fireEvent(window, new Event("online"));
    await screen.findByText("任务已停止");
  });
  it("404 不重复查询", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(
      getTask(id, new AbortController().signal),
    ).rejects.toMatchObject({ status: 404 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("拒绝重复发送停止请求", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(stopTask(id)).rejects.toMatchObject({ status: 503 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
describe("首页", () => {
  it("空白不能发", () => {
    render(<Search />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "   " } });
    expect(screen.queryByLabelText("发送指令")).toBeNull();
    expect(screen.getByLabelText("语音输入").getAttribute("type")).toBe(
      "button",
    );
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    expect(push).not.toHaveBeenCalled();
  });
  it("双击只提交一次，地址不包含原话", async () => {
    const fetcher = vi.fn(async (_url, init) =>
      Response.json({ ...executing, id: init.headers["idempotency-key"] }),
    );
    vi.stubGlobal("fetch", fetcher);
    render(<Search />);
    fireEvent.click(screen.getByText("搜索电影"));
    const pick = screen.getByText("星际穿越");
    fireEvent.click(pick);
    fireEvent.click(pick);
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(
        expect.stringMatching(/^\/tasks\/[a-f0-9]{32}$/),
      ),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("提交超时按请求标识查原任务", async () => {
    const fetcher = vi.fn(async () => {
      throw Error("timeout");
    });
    vi.stubGlobal("fetch", fetcher);
    render(<Search />);
    fireEvent.click(screen.getByText("搜索电影"));
    fireEvent.click(screen.getByText("热门电影"));
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(
        "/tasks/" + sessionStorage.getItem("recent") + "?check=1",
      ),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
