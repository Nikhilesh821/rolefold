import { CircleCheck, TriangleAlert, ChevronDown, Radio } from "lucide-react";
import { timestamp } from "./discovery.mjs";

const status = { stale: "Out of date", unavailable: "Unavailable", pending: "Pending", import: "Import needed" };

export function BoardReport({ data }) {
  const boards = [...data.sources].sort((a, b) =>
    Number(a.state === "ok") - Number(b.state === "ok") || a.company.localeCompare(b.company));
  return (
    <details className="report">
      <summary>
        <Radio />
        {data.responded} of {boards.length} boards available
        <ChevronDown />
      </summary>
      {data.refresh && <p className="sub" role="status">
        Last refresh · {data.refresh.succeeded} automatic feeds succeeded · {data.refresh.failed} failed · {data.refresh.cached} skipped during cooldown · {data.refresh.importsChecked} reviewed imports checked
      </p>}
      {data.history?.length > 0 && <details className="runs">
        <summary>Refresh history · {data.history.length} recent runs</summary>
        <ol>{data.history.map((run) => <li key={run.id}>
          <strong>{timestamp(run.started)} · {run.source}</strong>
          <small>{run.attempted ? run.succeeded + " of " + run.attempted + " feeds succeeded" : "No automatic feeds checked"}
            {" · "}{run.failed} failed · {run.importsAvailable} imports available · {run.jobs} openings</small>
        </li>)}</ol>
      </details>}
      <div className="board-grid">
        {boards.map((s) => (
          <div className="board" key={s.board}>
            {s.state === "ok" ? <CircleCheck /> : <TriangleAlert className="warn" />}
            <div>
              <strong>{s.company}</strong>
              <small>{s.provider} · {timestamp(s.reviewed ?? s.checked) || "Awaiting check"}</small>
            </div>
            <span>{s.state === "ok" ? s.count + (s.count === 1 ? " role" : " roles") : status[s.state]}</span>
          </div>
        ))}
      </div>
      <p className="sub">Unavailable boards and results older than 36 hours are hidden.
        Failed checks can be retried after one minute. Four employers require a reviewed web import. Counts include tracked jobs.</p>
    </details>
  );
}
