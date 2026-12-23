// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { Silence } from "../lib/voice";
import Search, { meetingNumber } from "../components/search";
import { describe as headline, taskHint } from "../lib/status";
import { detail } from "../lib/api";
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../components/orb", () => ({ default: () => null }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
  sessionStorage.clear();
});
it("无声和单次敲击不提交", () => {
  const speech = new Silence(false);
  expect(speech.sample(10, 0.1)).toBe("listen");
  expect(speech.sample(1500, 0)).toBe("listen");
  expect(speech.sample(6600, 0)).toBe("empty");
});
it("说话后停顿自动发送，报号保留较长停顿", () => {
  for (const numbers of [true, false]) {
    const s = new Silence(numbers);
    for (let t = 0; t <= 500; t += 50) s.sample(t, 0.04);
    expect(s.sample(1800, 0)).toBe("listen");
    expect(s.sample(1910, 0)).toBe(numbers ? "listen" : "send");
    expect(s.sample(2670, 0)).toBe("send");
    expect(s.sample(30000, 0.1)).toBe("limit");
  }
});
it("报号兼容分组、全角和幺，拒绝掺杂指令", () => {
  expect(meetingNumber("幺二三，四五六。")).toBe("123456");
  expect(meetingNumber("１２３-４")).toBe("1234");
  expect(meetingNumber("1234开会")).toBe("");
  expect(meetingNumber("123")).toBe("");
});
it("只补号码，不提前发请求", async () => {
  const fetcher = vi.fn(async (_url, options) =>
    Response.json({
      status: "pending",
      id: options.headers["idempotency-key"],
      created_at: "2026-12-23T08:00:00Z",
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  render(<Search />);
  fireEvent.change(screen.getByLabelText("输入指令"), {
    target: { value: "加入腾讯会议" },
  });
  fireEvent.click(screen.getByLabelText("发送指令"));
  const field = screen.getByLabelText("会议号");
  expect(field.getAttribute("type")).toBe("password");
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "1234" } });
  fireEvent.click(screen.getByLabelText("发送指令"));
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(push.mock.calls[0][0]).toMatch(/^\/tasks\/[a-f0-9]{32}$/);
});
it("填号成功仍需用户在 Mac 上点加入", () => {
  const t = detail.parse({
    id: "a".repeat(32),
    created_at: "2026-12-23T08:00:00Z",
    updated_at: "2026-12-23T08:00:01Z",
    intent: { action: "join_meeting", params: { redacted: true } },
    status: "done",
    error_code: null,
    result_note: null,
  });
  expect(headline(t)).toBe("会议号已填好");
  expect(
    taskHint({ ...t, status: "failed", error_code: "meeting_busy" }, false),
  ).toContain("使用中");
  expect(
    detail.safeParse({
      ...t,
      intent: {
        action: "join_meeting",
        params: { meeting_code: "1234", redacted: true },
      },
    }).success,
  ).toBe(false);
});
