import { options, locationFor } from "../../../lib/history";
import Header from "../../../components/header";
import Progress from "../../../components/progress";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    check?: string;
    from?: string;
    view?: string;
    limit?: string;
  }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { filter, size } = options(query.view, query.limit);
  const backTo = query.from === "history" ? locationFor(filter, size) : "/";
  return (
    <main className="task">
      <Header back backTo={backTo} />
      <Progress
        key={id}
        id={id}
        reviewing={query.from === "history" || query.from === "recent"}
        uncertain={query.check === "1"}
        historyUrl={backTo === "/" ? "/history" : backTo}
      />
    </main>
  );
}
