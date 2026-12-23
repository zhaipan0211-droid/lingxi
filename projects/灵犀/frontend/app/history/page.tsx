import Header from "../../components/header";
import HistoryPanel from "../../components/history";
import { options } from "../../lib/history";
import "./history.css";

export const metadata = { title: "历史任务 · 灵犀" };
export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; limit?: string }>;
}) {
  const params = await searchParams;
  return (
    <main className="history-page">
      <Header back />
      <HistoryPanel {...options(params.view, params.limit)} />
    </main>
  );
}
