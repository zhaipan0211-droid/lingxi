"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Clock3,
  History,
  Video,
  CalendarPlus,
  Square,
  Plus,
  RotateCw,
  AudioLines,
  Monitor,
  ChevronDown,
} from "lucide-react";
import Orb from "./orb";
import {
  type Task,
  finished,
  getTask,
  Issue,
  stopTask,
  idSchema,
} from "../lib/api";
import { describe, result, taskHint } from "../lib/status";

export default function Progress({
  id,
  uncertain,
  historyUrl = "/history",
  reviewing = false,
}: {
  historyUrl?: string;
  reviewing?: boolean;
  id: string;
  uncertain: boolean;
}) {
  const [task, set] = useState<Task>();
  const [problem, show] = useState("");
  const [now, tick] = useState(0);
  const [attempt, refresh] = useState(0);
  const [stopping, stop] = useState(false);
  const [warning, warn] = useState("");
  const lock = useRef(false);
  const done = !!task && finished(task);
  useEffect(() => {
    if (done) return;
    let timer: ReturnType<typeof setTimeout>, ctrl: AbortController;
    function cancel() {
      clearTimeout(timer);
      ctrl?.abort();
    }
    async function poll() {
      cancel();
      if (document.hidden) return;
      if (!navigator.onLine) {
        offline();
        return;
      }
      const { signal } = (ctrl = new AbortController());
      if (!idSchema.safeParse(id).success) {
        show("找不到这个任务");
        return;
      }
      try {
        const current = await getTask(id, signal);
        if (signal.aborted) return;
        tick(Date.now());
        set(current);
        show("");
        if (finished(current)) return;
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof Issue && e.status === 404) {
          set(undefined);
          show(uncertain ? "提交结果待核实" : "找不到这个任务");
          return;
        }
        if (e instanceof Issue && [401, 403].includes(e.status)) {
          set(undefined);
          show("访问受限");
          return;
        }
        show("连接中断，正在重连");
      }
      timer = setTimeout(poll, 1500);
    }
    function offline() {
      cancel();
      show("网络已断开");
    }
    const clock = setInterval(() => {
      if (!document.hidden) tick(Date.now());
    }, 1000);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void poll();
    };
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("online", poll);
    window.addEventListener("offline", offline);
    void poll();
    return () => {
      cancel();
      clearInterval(clock);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("online", poll);
      window.removeEventListener("offline", offline);
    };
  }, [id, attempt, done, uncertain]);
  async function halt() {
    if (lock.current) return;
    lock.current = true;
    stop(true);
    warn("");
    try {
      await stopTask(id);
    } catch (e) {
      if (!(e instanceof Issue && e.status === 409))
        warn("停止结果待核实，请查看最新状态");
      stop(false);
      lock.current = false;
    } finally {
      refresh((x) => x + 1);
    }
  }
  const success = task?.status === "done";
  const stale = !!task && !done && now - Date.parse(task.updated_at) > 120000;
  const archived =
    done && (reviewing || now - Date.parse(task.updated_at) > 120000);
  const title =
    problem ||
    (stale ? "进度暂未更新" : task ? describe(task) : "正在查询任务");
  const seconds = task
    ? Math.max(
        0,
        Math.floor(
          ((done ? Date.parse(task.updated_at) : now) -
            Date.parse(task.created_at)) /
            1000,
        ),
      )
    : 0;
  const action = task?.intent?.action;
  const meeting = action?.endsWith("_meeting");
  const join = action === "join_meeting";
  const movie = task?.intent?.params.movie_name || "热门电影";
  const info = result(task?.result_note ?? null);
  const executing = task?.status === "executing";
  return (
    <div className="layout">
      <div className="hero">
        <Orb running={!done && !problem} success={success} />
        <h1 aria-live="polite">{title}</h1>
        {task && (
          <p className="timer">
            <Clock3 size={16} />
            {archived && (
              <time dateTime={task.created_at}>
                {new Date(task.created_at).toLocaleString("zh-CN", {
                  month: "numeric",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })}{" "}
                ·
              </time>
            )}
            用时 {seconds} 秒
          </p>
        )}
      </div>
      <section className="outcome">
        {task && (
          <div
            className={
              "panel" +
              (success && meeting
                ? " meeting-result"
                : success
                  ? /星际穿越|流浪地球/.test(movie)
                    ? " film"
                    : " film generic"
                  : "")
            }
          >
            {success && meeting ? (
              <>
                {join ? <Video aria-hidden /> : <CalendarPlus aria-hidden />}
                <h2>腾讯会议</h2>
                <p>
                  {archived
                    ? join
                      ? "当时仅填写会议号，未自动入会"
                      : "当时已打开会中窗口"
                    : join
                      ? "请在 Mac 上点「加入会议」"
                      : "已在 Mac 上打开会中窗口"}
                </p>
              </>
            ) : success ? (
              <>
                <h2>{info.title || movie}</h2>
                <p>
                  <AudioLines />
                  {archived && task?.result_note?.startsWith("已在浏览器播放：")
                    ? "当时已在 Mac 上开始播放"
                    : archived && task?.result_note?.startsWith("已打开视频：")
                      ? "当时已打开视频，未确认播放"
                      : info.message}
                </p>
              </>
            ) : (
              <>
                <h2>
                  {task.intent?.action === "search_movie"
                    ? movie
                    : meeting
                      ? join
                        ? "加入腾讯会议"
                        : "快速会议"
                      : "灵犀助手"}
                </h2>
                <p>
                  <Monitor />
                  {taskHint(task, !!problem || stale)}
                </p>
              </>
            )}
          </div>
        )}
        {!task && problem && (
          <p>
            {problem === "访问受限"
              ? "请在 Mac 上核对设备授权。"
              : problem.startsWith("找不到")
                ? "请核对任务链接或返回首页。"
                : "请回查原任务，避免重复发送。"}
          </p>
        )}
        {task && (
          <details>
            <summary>
              任务详情 <ChevronDown size={16} />
            </summary>
            <p>
              创建于{" "}
              {new Date(task.created_at).toLocaleString("zh-CN", {
                hour12: false,
              })}
            </p>
            <p>任务编号 {id.slice(-8)}</p>
          </details>
        )}
        {!done && warning && <p role="alert">{warning}</p>}
        <div className="actions progress-actions">
          {!done &&
            (problem || stale) &&
            !problem.startsWith("找不到") &&
            problem !== "访问受限" && (
              <button onClick={() => refresh((x) => x + 1)}>
                <RotateCw />
                重新查询
              </button>
            )}
          {executing && (
            <button className="stop" disabled={stopping} onClick={halt}>
              <Square size={17} fill="currentColor" />
              {stopping ? "正在停止…" : "紧急停止"}
            </button>
          )}
          {(done || (!task && problem) || (!problem && task)) && (
            <Link className="history-action" href={historyUrl} prefetch={false}>
              <History size={19} />
              历史任务
            </Link>
          )}
          {(done || (!task && problem)) && (
            <Link
              className="primary"
              href={
                (uncertain && !task) ||
                (done && !success && task?.error_code !== "stopped")
                  ? "/?edit=1"
                  : "/"
              }
            >
              <Plus />
              {success || task?.error_code === "stopped"
                ? "新指令"
                : done && action === "search_movie"
                  ? "修改片名"
                  : "返回首页"}
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
