// Local-only, bounded diagnostics. Never retain text, URLs, stack traces or audio.
export function recordIssue(
  code: number | "render",
  recoverable: boolean,
  id?: string,
) {
  try {
    const page = location.pathname.startsWith("/tasks/")
      ? "task"
      : location.pathname === "/history"
        ? "history"
        : "home";
    const item = {
      at: new Date().toISOString(),
      version: "3-3",
      page,
      code,
      recoverable,
      id: id && /^[0-9a-f]{32}$/.test(id) ? id : crypto.randomUUID(),
    };
    const old = JSON.parse(sessionStorage.getItem("lx-issues") ?? "[]");
    sessionStorage.setItem(
      "lx-issues",
      JSON.stringify([...old.slice(-19), item]),
    );
  } catch {
    /* Storage is optional. */
  }
}
