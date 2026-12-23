"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import {
  RefreshCw,
  Clock3,
  Clapperboard,
  Video,
  CalendarPlus,
  AudioLines,
  ChevronRight,
  ChevronDown,
  WifiOff,
  History,
  ArrowUp,
} from "lucide-react";
import {
  filters,
  groupRows,
  locationFor,
  pick,
  summary,
  type Filter,
} from "../lib/history";
import { type Task, idSchema } from "../lib/api";
import { useList } from "../lib/use-list";

function Row({
  task,
  filter,
  size,
}: {
  task: Task;
  filter: Filter;
  size: number;
}) {
  const { title, badge, tone, note } = summary(task);
  const action = task.intent?.action;
  const Icon =
    action === "search_movie"
      ? Clapperboard
      : action === "join_meeting"
        ? Video
        : action === "create_meeting"
          ? CalendarPlus
          : AudioLines;
  const time = new Date(task.created_at);
  const target =
    "/tasks/" + task.id + "?from=history&view=" + filter + "&limit=" + size;
  return (
    <li>
      <Link
        className="history-row"
        href={target}
        id={"row-" + task.id}
        prefetch={false}
        onClick={() => {
          try {
            sessionStorage.setItem("lx-return", task.id);
          } catch {}
        }}
      >
        <span className={"kind " + (action ?? "")}>
          <Icon size={21} aria-hidden />
        </span>
        <span className="history-text">
          <span className="row-title">{title}</span>
          <span className="row-note">
            <time dateTime={task.created_at}>
              {time.toLocaleTimeString("zh-CN", {
                hour12: false,
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
            <span className="truncate">{note}</span>
          </span>
        </span>
        <span className={"badge " + tone}>{badge}</span>
        <ChevronRight className="row-arrow" size={16} aria-hidden />
      </Link>
    </li>
  );
}

export default function HistoryPanel({
  filter,
  size,
}: {
  filter: Filter;
  size: number;
}) {
  const limit = filter === "all" ? size : 100;
  const { items, limit: loaded, problem, loading, retry } = useList(limit);
  const ready = items !== undefined && loaded === limit;
  const data = items?.slice(0, limit) ?? [];
  const matches = pick(data, filter);
  const groups = groupRows(matches, new Date());
  const restored = useRef(false);
  useEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    try {
      const id = idSchema.safeParse(sessionStorage.getItem("lx-return")).data;
      sessionStorage.removeItem("lx-return");
      if (!id) return;
      const link = document.getElementById("row-" + id);
      if (link) {
        link.scrollIntoView({ block: "center", behavior: "instant" });
        link.focus({ preventScroll: true });
      }
    } catch {}
  }, [ready]);
  const empty = !problem && ready && !matches.length;
  return (
    <section className="history-panel" aria-label="任务记录">
      <div className="history-head">
        <div>
          <h1>历史任务</h1>
          <p>
            <Clock3 size={14} aria-hidden />
            最近 30 天
          </p>
        </div>
        <button
          className="refresh"
          disabled={loading}
          onClick={retry}
          aria-label="刷新历史"
        >
          <RefreshCw size={19} aria-hidden className={loading ? "spin" : ""} />
        </button>
      </div>
      <div className="history-toolbar">
        <nav className="history-tabs" aria-label="筛选任务">
          {(Object.keys(filters) as Filter[]).map((key) => (
            <Link
              key={key}
              href={locationFor(key, size)}
              replace
              scroll={false}
              onClick={() => window.scrollTo({ top: 0, behavior: "instant" })}
              aria-current={key === filter ? "page" : undefined}
            >
              {filters[key]}
            </Link>
          ))}
        </nav>
        <div role="status" className="sr-only">
          {loading
            ? "正在获取任务"
            : problem
              ? ""
              : "本次显示 " + matches.length + " 条任务"}
        </div>
        {problem && (
          <div className="history-error" role="alert">
            <WifiOff size={19} aria-hidden />
            <div>
              <strong>{problem}</strong>
              <p>
                {problem === "访问受限"
                  ? "请在 Mac 上重新配对手机"
                  : items
                    ? "当前为上次结果，联网后自动更新"
                    : "连接恢复后将自动重试"}
              </p>
            </div>
            <button onClick={retry}>重试</button>
          </div>
        )}
      </div>
      {!ready && !problem && !items && (
        <div className="history-placeholder" aria-hidden>
          {[0, 1, 2, 3].map((n) => (
            <i key={n} />
          ))}
        </div>
      )}
      {empty && (
        <div className="history-empty">
          <History size={42} aria-hidden />
          <h2>
            {data.length
              ? filter === "active"
                ? "没有进行中的任务"
                : "没有匹配的任务"
              : "还没有任务"}
          </h2>
          <p>
            {data.length
              ? "换个分类，看看其他记录。"
              : "搜片或打开腾讯会议后，记录会出现在这里。"}
          </p>
          <Link href={data.length ? locationFor("all", size) : "/"} replace>
            {data.length ? "查看全部" : "回首页发指令"}
          </Link>
        </div>
      )}
      {groups.map(([name, tasks]) => (
        <section className="day" key={name}>
          <h2>{name}</h2>
          <ul>
            {tasks.map((task) => (
              <Row key={task.id} task={task} filter={filter} size={size} />
            ))}
          </ul>
        </section>
      ))}
      {ready && data.length > 0 && (
        <div className="history-foot">
          {limit === data.length && limit < 100 ? (
            <Link
              href={locationFor(filter, size + 20)}
              replace
              scroll={false}
              prefetch={false}
            >
              加载更早的任务
              <ChevronDown size={17} />
            </Link>
          ) : data.length === 100 ? (
            <span>
              仅展示最近 100 条任务{filter !== "all" ? "中的匹配项" : ""}
            </span>
          ) : matches.length > 0 ? (
            <span>
              已显示最近 30 天的{filter === "all" ? "全部记录" : "匹配记录"}
            </span>
          ) : null}
          {matches.length > 8 && (
            <button
              onClick={() => window.scrollTo({ top: 0, behavior: "instant" })}
            >
              回到顶部
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
