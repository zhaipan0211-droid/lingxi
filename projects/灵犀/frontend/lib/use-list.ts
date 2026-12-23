"use client";
import { useCallback, useEffect, useState } from "react";
import { finished, Issue, listTasks, type Task } from "./api";

type State = {
  items?: Task[];
  limit?: number;
  problem?: string;
  loading: boolean;
};
export function useList(limit: number) {
  const [state, set] = useState<State>({ loading: true });
  const [attempt, advance] = useState(0);
  const retry = useCallback(() => advance((n) => n + 1), []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>,
      controller: AbortController | undefined;
    function cancel() {
      clearTimeout(timer);
      controller?.abort();
    }
    function offline() {
      cancel();
      set((old) => ({ ...old, problem: "网络已断开", loading: false }));
    }
    async function poll(user = false) {
      cancel();
      if (document.hidden) return;
      if (!navigator.onLine) {
        offline();
        return;
      }
      controller = new AbortController();
      const { signal } = controller;
      if (user) set((old) => ({ ...old, loading: true }));
      try {
        const { items } = await listTasks(limit, signal);
        if (signal.aborted) return;
        set({ items, limit, loading: false });
        if (items.some((task) => !finished(task)))
          timer = setTimeout(poll, 1500);
      } catch (err) {
        if (signal.aborted) return;
        if (err instanceof Issue && [401, 403].includes(err.status)) {
          set({ loading: false, problem: "访问受限" });
          return;
        }
        set((old) => ({ ...old, problem: "暂时无法获取任务", loading: false }));
        timer = setTimeout(poll, 5000);
      }
    }
    const resume = () => void poll();
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) resume();
    };
    const changed = (event: StorageEvent) => {
      if (event.key === "lx-update") resume();
    };
    void poll(true);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", restore);
    window.addEventListener("storage", changed);
    window.addEventListener("online", resume);
    window.addEventListener("offline", offline);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("storage", changed);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
    };
  }, [limit, attempt]);
  return { ...state, retry };
}
