"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import {
  Mic,
  Orbit,
  Globe2,
  Popcorn,
  ArrowUp,
  ChevronRight,
  LoaderCircle,
  Flame,
  Clapperboard,
  Video,
  CalendarPlus,
  History,
  CircleHelp,
  X,
} from "lucide-react";
import Orb from "./orb";
import {
  create,
  remember,
  recent,
  Issue,
  saveDraft,
  takeDraft,
} from "../lib/api";
import { recording, VoicePhase } from "../lib/voice";

const films = [
  ["热门电影", Flame],
  ["星际穿越", Orbit],
  ["流浪地球", Globe2],
  ["疯狂动物城", Popcorn],
] as const;
const digits: Record<string, string> = {
  零: "0",
  〇: "0",
  幺: "1",
  一: "1",
  二: "2",
  两: "2",
  兩: "2",
  三: "3",
  四: "4",
  五: "5",
  六: "6",
  七: "7",
  八: "8",
  九: "9",
};
export function meetingNumber(value: string) {
  const normalized = value
    .normalize("NFKC")
    .replace(/^(?:会议号|会议码|會議號|号码|號碼)(?:是|为|為)?[:：]?/, "")
    .replace(/[\s,.。、，-]/g, "")
    .replace(/[零〇幺一二两兩三四五六七八九]/g, (d) => digits[d]);
  return /^\d{4,12}$/.test(normalized) ? normalized : "";
}
export default function Search({
  running,
  latest,
  verified = false,
}: {
  running?: string;
  latest?: string;
  verified?: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [last, setLast] = useState<string>();
  const [mode, change] = useState<"home" | "movie" | "join">("home");
  const [phase, setPhase] = useState<VoicePhase>("ready");
  const [levels, sound] = useState(() => Array<number>(38).fill(0));
  const session = useRef<ReturnType<typeof recording> | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const resumeId = running ?? (verified ? latest : last);
  const listening = phase !== "ready",
    joining = mode === "join",
    movie = mode === "movie";
  function cancel() {
    session.current?.cancel();
    session.current = null;
    setPhase("ready");
  }
  useEffect(() => {
    const sync = () => {
      const previous = recent();
      setLast(previous);
      if (previous && new URLSearchParams(location.search).has("edit")) {
        const value = takeDraft(previous);
        if (value) {
          setText(value);
          input.current?.focus();
        }
      }
    };
    const frame = requestAnimationFrame(sync);
    function restore(e: PageTransitionEvent) {
      if (e.persisted) {
        lock.current = false;
        setWorking(false);
        sync();
      }
    }
    function hide() {
      if (document.hidden) cancel();
    }
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", cancel);
    window.addEventListener("pageshow", restore);
    return () => {
      cancelAnimationFrame(frame);
      session.current?.cancel();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", cancel);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  function choose(next: typeof mode) {
    if (lock.current || session.current) return;
    setError("");
    setText("");
    change(next);
    if (next === "join") input.current?.focus();
  }
  async function send(
    value: string,
    source: "voice" | "text" | "movie" = "text",
  ) {
    if (lock.current || session.current || !value.trim()) return;
    let instruction = value.trim();
    if (
      !joining &&
      /(?:加入|进入|加会|入会|参加|進入|加會|入會)/.test(instruction) &&
      /(?:会议|會議|加会|入会|加會|入會)/.test(instruction) &&
      !/[0-9０-９零〇幺一二两兩三四五六七八九]{2}/.test(
        instruction.replace(/[\s,，、.。-]/g, ""),
      ) &&
      !/取消|别|不要|怎么|如何/.test(instruction)
    ) {
      choose("join");
      return;
    }
    if (joining) {
      const number = meetingNumber(instruction);
      if (!number) {
        setError("请只说或输入完整会议号");
        return;
      }
      instruction = "加入腾讯会议，会议号" + number;
    }
    if (!navigator.onLine) {
      setError("网络已断开，连上后再发送");
      return;
    }
    const id = crypto.randomUUID().replaceAll("-", "");
    setError("");
    lock.current = true;
    setWorking(true);
    // Record only the ID before the write, so a refresh can query the same request.
    remember(id);
    if (movie || source === "movie") saveDraft(id, instruction);
    try {
      await create(id, instruction, movie ? "movie" : source);
    } catch (err) {
      if (err instanceof Issue && err.status < 500) {
        lock.current = false;
        setWorking(false);
        if (err.code === "missing_code") {
          choose("join");
          return;
        }
        setError(
          err.status === 403
            ? "请在 Mac 上允许这台手机访问"
            : "未能提交，请检查输入",
        );
        return;
      }
      remember(id);
      router.push("/tasks/" + id + "?check=1");
      return;
    }
    remember(id);
    try {
      localStorage.setItem("lx-update", id);
    } catch {}
    router.push("/tasks/" + id);
  }
  function speak() {
    if (session.current || lock.current) return;
    setError("");
    sound(Array(38).fill(0));
    const current = recording(joining, {
      phase: setPhase,
      level: (v) => sound((xs) => [...xs.slice(1), v]),
      receive: (value) => {
        if (session.current !== current) return;
        session.current = null;
        setPhase("ready");
        void send(value, "voice");
      },
      error: (message) => {
        if (session.current !== current) return;
        session.current = null;
        setPhase("ready");
        setError(message);
      },
    });
    session.current = current;
    void current.start();
  }
  const title =
    phase === "permission"
      ? "正在打开麦克风"
      : phase === "listening"
        ? "我在听…"
        : phase === "thinking"
          ? "正在识别…"
          : joining
            ? "会议号是多少？"
            : movie
              ? "想看什么电影？"
              : "有什么需要我做的？";
  const hint = listening
    ? phase === "thinking"
      ? "识别完成后自动执行"
      : joining
        ? "只需说会议号，可以分组报数"
        : "说完自动执行"
    : joining
      ? "只需补充号码，填好后在 Mac 加入"
      : movie
        ? "在 Mac 上搜索并播放相关视频"
        : "说出指令，或选择下方操作";
  return (
    <div className="layout">
      <div className="hero">
        <Orb running={listening || working} />
        <h1 aria-live="polite">{title}</h1>
        <p>{hint}</p>
      </div>
      <section className="search" aria-label="快捷操作与输入">
        <fieldset
          disabled={listening || working}
          className="picks grid grid-cols-2"
        >
          {movie ? (
            films.map(([name, Icon]) => (
              <button key={name} onClick={() => send(name, "movie")}>
                <Icon aria-hidden />
                {name}
              </button>
            ))
          ) : (
            <>
              <button onClick={() => choose("movie")}>
                <Clapperboard aria-hidden />
                搜索电影
              </button>
              <button onClick={() => choose("join")}>
                <Video aria-hidden />
                加入会议
              </button>
              <button onClick={() => send("创建一个腾讯会议")}>
                <CalendarPlus aria-hidden />
                创建会议
              </button>
              <button
                className="history-shortcut"
                onClick={() => router.push("/history")}
              >
                <History aria-hidden />
                历史任务
                {running && <i aria-label="有任务进行中" />}
              </button>
            </>
          )}
        </fieldset>
        <div className="feedback" aria-live="polite">
          {working
            ? "正在提交…"
            : !listening && (
                <>
                  {error && <span>{error}</span>}
                  {mode !== "home" ? (
                    <button onClick={() => choose("home")}>返回首页</button>
                  ) : !error && resumeId ? (
                    <Link
                      href={
                        "/tasks/" + resumeId + (running ? "" : "?from=recent")
                      }
                      prefetch={false}
                    >
                      {running ? "查看执行进度" : "查看上次任务"}{" "}
                      <ChevronRight size={15} />
                    </Link>
                  ) : null}
                  {mode === "home" && (
                    <button
                      className="voice-help"
                      onClick={() => help.current?.showModal()}
                    >
                      <CircleHelp size={15} aria-hidden />
                      语音帮助
                    </button>
                  )}
                </>
              )}
        </div>
        {listening ? (
          <div className="recorder">
            <i />
            <div className="wave" aria-hidden>
              {levels.map((v, i) => (
                <b key={i} style={{ height: 4 + v * 26 + "px" }} />
              ))}
            </div>
            <button onClick={cancel}>取消</button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
            className="flex items-center"
          >
            <input
              ref={input}
              autoComplete="off"
              spellCheck={false}
              type={joining ? "password" : "text"}
              inputMode={joining ? "numeric" : "text"}
              aria-label={joining ? "会议号" : movie ? "电影名" : "输入指令"}
              placeholder={
                joining
                  ? "输入或说出会议号"
                  : movie
                    ? "输入电影名"
                    : "输入指令或点麦克风"
              }
              enterKeyHint="send"
              maxLength={joining ? 24 : 500}
              value={text}
              readOnly={working}
              onChange={(e) => {
                setText(e.target.value);
                setError("");
              }}
            />
            {working ? (
              <button disabled aria-label="正在提交">
                <LoaderCircle className="spin" />
              </button>
            ) : text.trim() ? (
              <button
                type="submit"
                aria-label={movie ? "搜索并播放" : "发送指令"}
              >
                <ArrowUp />
              </button>
            ) : (
              <button
                key="microphone"
                type="button"
                aria-label="语音输入"
                onClick={speak}
              >
                <Mic size={23} />
              </button>
            )}
          </form>
        )}
        <dialog ref={help} aria-labelledby="voice-title">
          <button
            aria-label="关闭"
            className="close"
            onClick={() => help.current?.close()}
          >
            <X />
          </button>
          <h2 id="voice-title">轻点一次，说完就行</h2>
          <p>
            点麦克风，第一次使用时允许录音。看到「我在听」就可以说话。停顿后自动执行，想放弃就点「取消」。
          </p>
          <ul>
            <li>“帮我播放电影星际穿越”</li>
            <li>
              “加入腾讯会议” <small>可以接着说会议号</small>
            </li>
            <li>“创建一个腾讯会议”</li>
          </ul>
          <h3>语音用不了？</h3>
          <p>
            请用 Safari 或 Chrome，检查网站的麦克风权限。手机须使用已信任的
            HTTPS 地址。若有证书警告，先在 Mac
            的「连接手机」页核对，也可以打字。
          </p>
          <p>
            录音只在这台 Mac 上转写。指令文字由 DeepSeek
            解析，会议号在本机处理。
          </p>
        </dialog>
      </section>
    </div>
  );
}
