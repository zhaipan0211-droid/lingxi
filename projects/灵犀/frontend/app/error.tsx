"use client";
import { useEffect } from "react";
import Link from "next/link";
import { recordIssue } from "../lib/diagnostics";
export default function ErrorPage({ reset }: { reset: () => void }) {
  useEffect(() => {
    recordIssue("render", true);
  }, []);
  return (
    <main className="items-center justify-center gap-5 text-center">
      <h1>页面暂时无法显示</h1>
      <p>重新加载不会再次发出任务。</p>
      <button className="primary rounded-full px-6 py-3" onClick={reset}>
        重新加载
      </button>
      <Link href="/history">查看历史任务</Link>
    </main>
  );
}
