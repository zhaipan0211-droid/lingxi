import { it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";
const base = "http://127.0.0.1:3131/api/v1/";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("不开放未授权的列表路径和 GET 转写接口", async () => {
  for (const path of ["tasks/all", "transcribe"])
    expect((await proxy(new NextRequest(base + path))).status).toBe(404);
});
it("拒绝跨站提交", async () => {
  const req = new NextRequest(base + "tasks", {
    method: "POST",
    headers: { Origin: "https://example.org" },
  });
  expect((await proxy(req)).status).toBe(403);
});
it("配置缺失时不调用后端", async () => {
  vi.stubEnv("LINGXI_PROXY_SECRET", "");
  expect((await proxy(new NextRequest(base + "health"))).status).toBe(503);
});
it("只转发固定后端，移除伪造头", async () => {
  vi.stubEnv("LINGXI_PROXY_SECRET", crypto.randomUUID());
  vi.stubEnv("LINGXI_API", "http://127.0.0.1:18001");
  const fetcher = vi.fn(async (_url: string, options: RequestInit) => {
    const h = new Headers(options.headers);
    expect(h.has("x-forwarded-for")).toBe(false);
    expect(h.get("x-lingxi-proxy")).toBe(process.env.LINGXI_PROXY_SECRET);
    return Response.json({ status: "ok" });
  });
  vi.stubGlobal("fetch", fetcher);
  const req = new NextRequest(base + "health", {
    headers: { "x-forwarded-for": "bad", "x-lingxi-proxy": "bad" },
  });
  expect((await proxy(req)).status).toBe(200);
  expect(fetcher.mock.calls[0][0]).toBe("http://127.0.0.1:18001/api/v1/health");
});
it("转写限制大小、格式和来源", async () => {
  vi.stubEnv("LINGXI_PROXY_SECRET", crypto.randomUUID());
  vi.stubEnv("LINGXI_API", "http://127.0.0.1:18001");
  const headers = {
    "content-length": String(6 * 1024 * 1024),
    "content-type": "multipart/form-data; boundary=test",
    origin: "http://127.0.0.1:3131",
  };
  const req = () =>
    new NextRequest(base + "transcribe", { method: "POST", headers });
  expect((await proxy(req())).status).toBe(422);
  headers["content-length"] = "10";
  headers["content-type"] = "text/plain";
  expect((await proxy(req())).status).toBe(422);
  headers.origin = "https://example.org";
  expect((await proxy(req())).status).toBe(403);
});

it("历史仅允许单个 1 到 100 的数量参数", async () => {
  vi.stubEnv("LINGXI_PROXY_SECRET", crypto.randomUUID());
  vi.stubEnv("LINGXI_API", "http://127.0.0.1:18001");
  const send = vi.fn(async (url: string) => Response.json({ url }));
  vi.stubGlobal("fetch", send);
  for (const query of [
    "limit=101",
    "limit=0",
    "limit=1&limit=2",
    "owner=user",
    "limit=1.5",
  ])
    expect((await proxy(new NextRequest(base + "tasks?" + query))).status).toBe(
      422,
    );
  expect(send).not.toHaveBeenCalled();
  for (const suffix of ["", "?limit=100"]) {
    const res = await proxy(new NextRequest(base + "tasks" + suffix));
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe(
      "http://127.0.0.1:18001/api/v1/tasks" + (suffix || "?limit=20"),
    );
  }
});
