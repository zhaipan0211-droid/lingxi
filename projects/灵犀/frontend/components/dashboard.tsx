"use client";
import { finished } from "../lib/api";
import { useList } from "../lib/use-list";
import Search from "./search";

export default function Dashboard() {
  const { items, problem } = useList(20);
  const running = items?.find((t) => !finished(t));
  return (
    <Search
      running={running?.id}
      latest={items?.[0]?.id}
      verified={!!items && !problem}
    />
  );
}
