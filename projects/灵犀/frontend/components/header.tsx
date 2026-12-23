"use client";
import Link from "next/link";
import { ChevronLeft, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { health, Issue } from "../lib/api";

export default function Header({
  back = false,
  backTo = "/",
}: {
  back?: boolean;
  backTo?: string;
}) {
  const [local, setLocal] = useState(false);
  const [state, set] = useState("正在连接");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, controller: AbortController;
    async function check() {
      clearTimeout(timer);
      controller?.abort();
      const { signal } = (controller = new AbortController());
      if (document.hidden) return;
      if (!navigator.onLine) return offline();
      try {
        await health(signal);
        if (!signal.aborted) {
          set("Mac 已连接");
          setLocal(location.origin === "http://127.0.0.1:3131");
        }
      } catch (e) {
        if (!signal.aborted) {
          const denied = e instanceof Issue && e.status === 403;
          set(denied ? "访问受限" : "连接中断");
          // A revoked mobile session may still show a completed task or idle list.
          if (denied && location.protocol === "https:") location.replace("/");
        }
      }
      if (!signal.aborted) timer = setTimeout(check, 15000);
    }
    function offline() {
      clearTimeout(timer);
      controller?.abort();
      set("连接中断");
    }
    void check();
    window.addEventListener("online", check);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller?.abort();
      clearTimeout(timer);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return (
    <header className="flex items-center">
      {back && (
        <Link
          href={backTo}
          replace={backTo !== "/"}
          className="back"
          aria-label={backTo === "/" ? "返回首页" : "返回历史任务"}
        >
          <ChevronLeft />
        </Link>
      )}
      <div className="brand flex items-center">
        <svg viewBox="0 0 40 28" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="l" x2="1" y2=".6">
              <stop stopColor="#9580ff" />
              <stop offset=".5" stopColor="#d8baff" />
              <stop offset="1" stopColor="#9987ff" />
            </linearGradient>
          </defs>
          <g stroke="url(#l)" strokeWidth=".58">
            {Array.from({ length: 17 }, (_, i) => {
              const v = i / 16;
              return (
                <path
                  key={i}
                  d={
                    "M20 14C8 " +
                    (2 + v * 10) +
                    " 2 4 2 16S11 " +
                    (32 - v * 13) +
                    " 20 14S38 " +
                    (-4 + v * 12) +
                    " 38 11S32 " +
                    (26 - v * 10) +
                    " 20 14Z"
                  }
                />
              );
            })}
          </g>
        </svg>
        灵犀
      </div>
      <span
        role="status"
        className={
          "connection ml-auto " + (state === "Mac 已连接" ? "live" : "")
        }
      >
        {state}
      </span>
      {local && (
        <a
          className="pair"
          target="_blank"
          rel="noreferrer"
          href="http://127.0.0.1:3133/"
        >
          <Smartphone size={17} />
          连接手机
        </a>
      )}
    </header>
  );
}
