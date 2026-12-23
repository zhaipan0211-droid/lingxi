import { recordIssue } from "./diagnostics";
import { z } from "zod";

export const idSchema = z.string().regex(/^[0-9a-f]{32}$/);
const time = z.iso.datetime({ offset: true });
const status = z.enum([
  "pending",
  "parsing",
  "parsed",
  "executing",
  "done",
  "failed",
]);
const basic = z.object({ id: idSchema, status });
const created = basic.extend({ created_at: time });
export const detail = created
  .extend({
    updated_at: time,
    result_note: z.string().nullable(),
    error_code: z.string().nullable(),
    intent: z
      .object({
        action: z.enum([
          "search_movie",
          "unknown",
          "join_meeting",
          "create_meeting",
        ]),
        params: z
          .object({
            movie_name: z.string().optional(),
            redacted: z.literal(true).optional(),
          })
          .strict(),
      })
      .refine(
        (i) =>
          !i.action.endsWith("_meeting") ||
          (i.params.redacted === true && !i.params.movie_name),
      )
      .nullable(),
  })
  .refine(
    (t) =>
      !["parsed", "executing", "done"].includes(t.status) ||
      (!!t.intent && (t.status === "parsed" || t.intent.action !== "unknown")),
  );
export type Task = z.infer<typeof detail>;
export function finished(t: Task) {
  return (
    t.status === "done" ||
    t.status === "failed" ||
    (t.status === "parsed" && t.intent?.action === "unknown")
  );
}
export class Issue extends Error {
  constructor(
    public status: number,
    public code = "",
  ) {
    super("请求未完成");
  }
}
const root = "/api/v1/";
async function request<T>(
  url: string,
  schema: z.ZodType<T>,
  options: RequestInit = {},
  ms = 8000,
) {
  const attempts = options.method ? 1 : 3;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(root + url, {
        cache: "no-store",
        ...options,
        signal: AbortSignal.any([
          AbortSignal.timeout(ms),
          ...(options.signal ? [options.signal] : []),
        ]),
      });
      if (!res.ok) {
        const value = await res.json().catch(() => null);
        throw new Issue(
          res.status,
          typeof value?.error?.code === "string" ? value.error.code : "",
        );
      }
      const result = schema.safeParse(await res.json());
      if (!result.success) throw new Issue(502);
      return result.data;
    } catch (err) {
      if (
        options.signal?.aborted ||
        (err instanceof Issue && err.status < 500) ||
        attempt === attempts - 1
      ) {
        if (!options.signal?.aborted) {
          const status = err instanceof Issue ? err.status : 0;
          recordIssue(
            status,
            status === 0 || status >= 500,
            url.split("/")[1] ??
              new Headers(options.headers).get("idempotency-key") ??
              undefined,
          );
        }
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
    }
  }
  throw new Issue(503);
}
export const health = (signal: AbortSignal) =>
  request("health", z.object({ status: z.literal("ok") }), { signal });
export function create(
  id: string,
  instruction: string,
  source: "text" | "movie" | "voice" = "text",
) {
  return request(
    "tasks",
    created.refine((t) => t.id === id),
    {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": id },
      body: JSON.stringify({ instruction, source }),
    },
    15000,
  );
}
export const getTask = (id: string, signal: AbortSignal) =>
  request(
    "tasks/" + id,
    detail.refine((t) => t.id === id),
    { signal },
  );
export const stopTask = (id: string) =>
  request(
    "tasks/" + id + "/stop",
    basic.refine((t) => t.id === id),
    { method: "POST" },
    10000,
  );
export function remember(id: string) {
  try {
    sessionStorage.setItem("recent", id);
  } catch {}
}
export function recent() {
  try {
    return idSchema.safeParse(sessionStorage.getItem("recent")).data;
  } catch {
    return undefined;
  }
}

// Keep just one editable draft in this tab's JS memory, never the URL or storage.
let draft: { id: string; name: string } | undefined;
export function saveDraft(id: string, name: string) {
  draft = { id, name };
}
export function takeDraft(id: string) {
  if (draft?.id !== id) return;
  const value = draft.name;
  draft = undefined;
  return value;
}

export function transcribe(blob: Blob, ext: string, signal: AbortSignal) {
  const form = new FormData();
  form.append("file", blob, "speech." + ext);
  return request(
    "transcribe",
    z.object({ text: z.string().trim().min(1).max(500) }),
    { method: "POST", body: form, signal },
    60000,
  );
}

export const historySchema = z
  .object({
    items: z.array(detail).max(100),
    total: z.number().int().min(0).max(100),
  })
  .refine(
    ({ items, total }) =>
      items.length === total &&
      new Set(items.map((item) => item.id)).size === total,
  );
export const listTasks = (limit: number, signal: AbortSignal) =>
  request(
    "tasks?limit=" + limit,
    historySchema.refine((r) => r.total <= limit),
    { signal },
  );
