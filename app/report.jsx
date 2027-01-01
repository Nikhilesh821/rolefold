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
        Last refresh · {data.refresh.succeeded} automatic feeds succeeded · {data.refresh.failed} failed · {data.refresh.cached} skipped during cooldown · {data.refresh.importsChecked} local imports checked
      </p>}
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
