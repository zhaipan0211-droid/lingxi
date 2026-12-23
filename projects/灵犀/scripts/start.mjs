// Local demo only. Keep the API and Next bound to loopback. Admit one approved
// browser over LAN HTTPS for this process lifetime, without a public account.
import { spawn, execFileSync } from "node:child_process";
import { randomBytes, randomInt, X509Certificate } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const loop = "127.0.0.1",
  local = "http://127.0.0.1:3133";
const certPath = "./data/certs/lingxi.crt",
  keyPath = "./data/certs/lingxi.key";
let ip = "";
try {
  const addr = execFileSync("ipconfig", ["getifaddr", "en0"], {
    encoding: "utf8",
  }).trim();
  if (
    existsSync(certPath) &&
    existsSync(keyPath) &&
    new X509Certificate(readFileSync(certPath)).checkIP(addr)
  )
    ip = addr;
} catch {}
const phone = ip ? "https://" + ip + ":3443" : "";
const env = {
  ...process.env,
  LINGXI_PROXY_SECRET: randomBytes(32).toString("hex"),
  LINGXI_DEFAULT_OWNER: "local-web",
  LINGXI_MOVIE_ONLY: "0",
  LINGXI_WEB: "1",
  HOSTNAME: loop,
  PORT: "3131",
  LINGXI_FAKE_ASR: "0",
  LINGXI_FAKE_EXECUTOR: "0",
  LINGXI_FAKE_MODEL: "0",
  LINGXI_API: "http://127.0.0.1:18001",
  LINGXI_PHONE_ORIGIN: phone,
};
const children = [];
function shutdown(code) {
  for (const child of children)
    if (child.exitCode === null) child.kill("SIGTERM");
  process.exit(code);
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => shutdown(0));
process.on("exit", () => {
  for (const child of children) child.kill();
});
function launch(cwd, command, args) {
  const child = spawn(command, args, { cwd, env, stdio: "inherit" });
  children.push(child);
  child.once("exit", (code) => shutdown(code ?? 1));
}
launch("backend", ".venv/bin/python", [
  "-m",
  "uvicorn",
  "app.main:app",
  "--host",
  loop,
  "--port",
  "18001",
  "--no-access-log",
  "--log-level",
  "warning",
]);
launch("frontend", process.execPath, [".next/standalone/server.js"]);
if (!phone) console.log("当前网络地址与证书不匹配，仅开放 Mac 本机。");
else {
  const requests = new Map();
  let allowed = null;
  function view(res, body) {
    res.writeHead(200, {
      "Content-Type": "text/html;charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'none';style-src 'unsafe-inline';form-action 'self'",
    });
    res.end(
      '<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><title>灵犀 · 设备授权</title><style>body{background:#06070f;color:#fafaff;margin:14vh auto;width:min(88%,420px);font:17px/1.75 system-ui}h1{font-size:26px}p{color:#c6c8e2}strong{font-size:36px;letter-spacing:6px}input,button,a{display:block;border:0;border-radius:22px;background:#b5baff;color:#11122a;padding:12px 20px;font-size:17px;text-align:center;margin-block:18px;text-decoration:none}input{background:#222434;color:white}</style><h1>灵犀 · 连接手机</h1>' +
        body +
        "</html>",
    );
  }
  function deny(res) {
    res.writeHead(403, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        error: { code: "forbidden", message: "请先在 Mac 上允许这台手机访问" },
      }),
    );
  }
  http
    .createServer(async (req, res) => {
      if (
        req.headers.host === local.slice(7) &&
        req.method === "GET" &&
        req.url === "/ca.crt"
      ) {
        res.writeHead(200, {
          "Content-Type": "application/x-x509-ca-cert",
          "Content-Disposition": "attachment; filename=lingxi.crt",
        });
        return res.end(readFileSync(certPath));
      }
      if (req.headers.host !== local.slice(7) || req.url !== "/")
        return deny(res);
      let message = "";
      if (req.method === "POST") {
        if (
          req.headers.origin !== local ||
          Number(req.headers["content-length"] ?? Infinity) > 100
        )
          return deny(res);
        let data = "";
        for await (const chunk of req) data += chunk;
        const pin = new URLSearchParams(data).get("pin");
        const match = [...requests].find(
          ([, v]) => v.pin === pin && v.until > Date.now(),
        );
        if (pin === "off") {
          allowed = null;
          message = "已断开手机连接。";
        } else if (match) {
          allowed = match[0];
          requests.clear();
          message = "已允许这台手机。请在手机上点「进入灵犀」。";
        } else message = "号码无效或已过期，请刷新手机页面。";
      }
      view(
        res,
        "<p>" +
          message +
          "</p><p>手机连同一 Wi-Fi，打开 " +
          phone +
          '，把手机显示的 6 位数字填在这里。只允许你自己的设备。</p><form method="post"><input name="pin" placeholder="手机上的 6 位数字" aria-label="配对号码" inputmode="numeric" pattern="[0-9]{6}" required><button>允许连接</button></form>' +
          (allowed
            ? '<form method="post"><button name="pin" value="off">断开已连接的手机</button></form>'
            : "") +
          '<details><summary>语音用不了？</summary><p>先确认手机浏览器允许使用麦克风。若提示证书不受信任，请核对本机地址和证书，勿跳过警告。</p><a href="/ca.crt">下载本机公开证书</a></details>',
      );
    })
    .listen(3133, loop);
  https
    .createServer(
      { key: readFileSync(keyPath), cert: readFileSync(certPath) },
      (req, res) => {
        if (req.headers.host !== phone.slice(8)) return deny(res);
        const sid = req.headers.cookie?.match(
          /(?:^|; )__Host-lx=([a-f0-9]{64})(?:;|$)/,
        )?.[1];
        if (!allowed || sid !== allowed) {
          if (req.url !== "/" || req.method !== "GET") return deny(res);
          for (const [key, v] of requests)
            if (v.until < Date.now()) requests.delete(key);
          if (requests.size >= 32) return deny(res);
          const key = randomBytes(32).toString("hex");
          let pin;
          do {
            pin = String(randomInt(100000, 1000000));
          } while ([...requests.values()].some((v) => v.pin === pin));
          requests.set(key, { pin, until: Date.now() + 300000 });
          res.setHeader(
            "Set-Cookie",
            "__Host-lx=" + key + "; Path=/; Secure; HttpOnly; SameSite=Strict",
          );
          return view(
            res,
            "<p>在 Mac 上打开 " +
              local +
              "，输入下面的号码，允许这台手机连接。号码 5 分钟内有效。</p><strong>" +
              pin +
              '</strong><a href="/">进入灵犀</a>',
          );
        }
        if (req.method === "POST" && req.headers.origin !== phone)
          return deny(res);
        if (
          !["GET", "POST", "HEAD"].includes(req.method) ||
          !/^\/(?:$|_next\/|tasks\/|history(?:$|\?)|api\/v1\/|stars\.png$|icon\.svg|\?)/.test(
            req.url,
          )
        )
          return deny(res);
        const headers = { host: "127.0.0.1:3131" };
        for (const k of [
          "content-type",
          "content-length",
          "origin",
          "idempotency-key",
          "accept",
          "accept-encoding",
          "rsc",
          "next-router-state-tree",
          "next-router-prefetch",
          "next-url",
          "user-agent",
        ])
          if (req.headers[k]) headers[k] = req.headers[k];
        const upstream = http.request(
          {
            hostname: loop,
            port: 3131,
            method: req.method,
            path: req.url,
            headers,
          },
          (r) => {
            res.writeHead(r.statusCode, r.headers);
            r.pipe(res);
          },
        );
        upstream.on("error", () => {
          if (!res.headersSent)
            res.writeHead(503, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              error: { code: "unavailable", message: "暂时无法连接" },
            }),
          );
        });
        req.pipe(upstream);
      },
    )
    .listen(3443, ip);
  console.log("手机", phone, "Mac 允许连接", local);
}
