"use client";
import { Check } from "lucide-react";
import { useRef, useState, useEffect } from "react";
import { renderer } from "../lib/light";

export default function Orb({
  running = false,
  success = false,
}: {
  running?: boolean;
  success?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [paused, pause] = useState(false);
  const mode = useRef({ paused, success, running });
  useEffect(() => {
    mode.current = { paused, success, running };
  }, [paused, success, running]);
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const draw = renderer(g);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => pause(reduced.matches);
    change();
    reduced.addEventListener("change", change);
    let last = 0,
      visible = true,
      handle = 0;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer.observe(el);
    draw(0, false, false);
    function tick(now: number) {
      const dt = Math.min(0.08, (now - last) / 1000);
      const { paused, running, success } = mode.current;
      if (!paused && visible && !document.hidden && dt >= 0.03) {
        last = now;
        draw(dt, running, success);
      }
      handle = requestAnimationFrame(tick);
    }
    handle = requestAnimationFrame(tick);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(handle);
      reduced.removeEventListener("change", change);
    };
  }, []);
  return (
    <button
      className={"orb" + (success ? " success" : "")}
      aria-label={paused ? "播放光球" : "暂停光球"}
      onClick={() => pause(!paused)}
    >
      <canvas width={576} height={576} ref={canvas} />
      {success && (
        <span>
          <Check aria-hidden strokeWidth={3} />
        </span>
      )}
    </button>
  );
}
