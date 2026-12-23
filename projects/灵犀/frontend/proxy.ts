import { NextRequest, NextResponse } from "next/server";

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status });
export const config = { matcher: "/api/:path*" };

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const action = req.method + " " + path;
  const audio = action === "POST /api/v1/transcribe";
  const history = action === "GET /api/v1/tasks";
  let query = "";
  if (history) {
    const params = req.nextUrl.searchParams;
    const limit = params.get("limit") ?? "20";
    if (
      [...params.keys()].some((k) => k !== "limit") ||
      params.getAll("limit").length > 1 ||
      !/^([1-9][0-9]?|100)$/.test(limit)
    )
      return fail(422, "invalid_input", "请检查任务数量");
    query = "?limit=" + limit;
  }
  const create = action === "POST /api/v1/tasks";
  if (
    !create &&
    !history &&
    !audio &&
    action !== "GET /api/v1/health" &&
    !/^GET \/api\/v1\/tasks\/[a-f0-9]{32}$/.test(action) &&
    !/^POST \/api\/v1\/tasks\/[a-f0-9]{32}\/stop$/.test(action)
  )
    return fail(404, "not_found", "入口不存在");
  const origin = req.headers.get("origin");
  const allowed = ["http://127.0.0.1:3131", process.env.LINGXI_PHONE_ORIGIN];
  if (
    (req.method === "POST" || origin) &&
    (!origin || !allowed.includes(origin))
  )
    return fail(403, "forbidden", "请从本机或授权手机打开");
  const base = process.env.LINGXI_API;
  const key = process.env.LINGXI_PROXY_SECRET;
  if (!key || !base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
    return fail(503, "unavailable", "服务尚未就绪");
  const headers = new Headers({ "x-lingxi-proxy": key });
  const cookie = req.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  let body: string | ArrayBuffer | undefined;
  if (audio) {
    const type = req.headers.get("content-type") ?? "";
    const size = Number(req.headers.get("content-length") ?? Infinity);
    if (!/^multipart\/form-data;\s*boundary=/i.test(type))
      return fail(422, "bad_audio", "无效录音");
    if (!(size > 0 && size <= 5 * 1024 * 1024 + 8192))
      return fail(422, "audio_too_large", "语音太长");
    headers.set("content-type", type);
    body = await req.arrayBuffer();
    if (body.byteLength !== size) return fail(422, "bad_audio", "录音不完整");
  }
  if (create) {
    const id = req.headers.get("idempotency-key") ?? "";
    if (
      !/^[a-f0-9]{32}$/.test(id) ||
      req.headers.get("content-type") !== "application/json" ||
      Number(req.headers.get("content-length") ?? Infinity) > 4096
    )
      return fail(422, "invalid_input", "请检查输入");
    headers.set("content-type", "application/json");
    headers.set("idempotency-key", id);
    body = await req.text();
  }
  try {
    const res = await fetch(base + path + query, {
      headers,
      body,
      method: req.method,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(audio ? 58000 : create ? 14000 : 7500),
    });
    const out = new Headers({
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    for (const cookie of res.headers.getSetCookie())
      out.append("set-cookie", cookie);
    return new Response(res.body, { status: res.status, headers: out });
  } catch {
    return fail(503, "unavailable", "暂时连不上 Mac");
  }
}
