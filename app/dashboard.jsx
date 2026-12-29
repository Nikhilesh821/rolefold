"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, CalendarCheck, Check, ChevronRight, Plus } from "lucide-react";
import { canPlan, planning, reminder, sampleProgress, summary } from "./progress.mjs";
import "./resume.css";
import "./dashboard.css";

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});
const display = (date) => dateFormat.format(new Date(date + "T00:00:00Z"));

function Modal({ children, title, close }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="resume-review plan-dialog" ref={ref} onCancel={close} aria-labelledby="plan-title">
    <h2 id="plan-title">{title}</h2>
    {children}
  </dialog>;
}

function Planner({ app, save, close, today, busy, error }) {
  const [rounds, setRounds] = useState(app.plan?.rounds || []);
  const [task, setTask] = useState(reminder(app) || { date: "", note: "" });
  const edit = (index, patch) =>
    setRounds(rounds.map((row, i) => i === index ? { ...row, ...patch } : row));
  return (
    <form className="dialogpad block planner" onSubmit={async (e) => {
      e.preventDefault();
      const followUp = { ...task, stage: app.status, note: task.note.trim(), suggested: false };
      if (await save({ rounds, followUp })) close();
    }}>
      <p className="sub">{app.job.title} · {app.status}</p>
      {app.status === "Interview" && (
        <section>
          <h3>Interview rounds</h3>
          {rounds.map((r, i) => (
            <fieldset key={i}>
              <legend>Round {i + 1}</legend>
              <div className="fields">
                <label>Round name
                  <input value={r.title} required maxLength={65} pattern={String.raw`.*\S.*`}
                    onChange={(e) => edit(i, { title: e.target.value })} />
                </label>
                <label>Interview date
                  <input type="date" value={r.date} required max={r.done ? today : "9999-12-31"}
                    onChange={(e) => edit(i, { date: e.target.value })} />
                </label>
              </div>
              <div className="plan-line">
                <label className="check">
                  <input type="checkbox" checked={r.done} onChange={(e) => edit(i, { done: e.target.checked })} />
                  Completed
                </label>
                <button type="button" className="link" onClick={() => setRounds(rounds.filter((_, n) => n !== i))}>
                  Remove
                </button>
              </div>
            </fieldset>
          ))}
          <button type="button" className="outline add-round"
            onClick={() => setRounds([...rounds, { title: "", date: today, done: false }])}>
            <Plus /> Add round
          </button>
        </section>
      )}
      <h3>Follow-up</h3>
      <label>Follow-up date (IST)
        <input type="date" value={task.date} max="9999-12-31"
          onChange={(e) => setTask({ ...task, date: e.target.value, done: false })} />
      </label>
      {task.date && (
        <>
          <label>Note (optional)
            <input value={task.note} placeholder="Ask about the next round" maxLength={140}
              onChange={(e) => setTask({ ...task, note: e.target.value })} />
          </label>
          <div className="plan-line">
            <label className="check">
              <input type="checkbox" checked={!!task.done}
                onChange={(e) => setTask({ ...task, done: e.target.checked })} />
              Completed
            </label>
            <button className="link" type="button" onClick={() => setTask({ date: "", note: "" })}>
              Clear date
            </button>
          </div>
        </>
      )}
      <small>Reminders appear here until the status changes or you mark them done. No email is sent.</small>
      <div className="row">
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} type="submit" className="primary">Save plan</button>
        <button type="button" className="outline" onClick={close}>Cancel</button>
      </div>
    </form>
  );
}

export function Dashboard({ apps, change: persist, busy, error }) {
  const [editing, edit] = useState(null);
  const [example, setExample] = useState(null);
  const [now, setNow] = useState(Date.now);
  const [days, setDays] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const interval = setInterval(tick, 60000);
    window.addEventListener("focus", tick);
    return () => { clearInterval(interval); window.removeEventListener("focus", tick); };
  }, []);
  const sample = example;
  const items = sample || apps;
  const stats = summary(items, days, now);
  const { today, interviews, queue, due } = planning(items, now);
  const eligible = items.filter((a) => canPlan(a) && a.applied <= now);
  const current = eligible.find((a) => a.job.id === editing && canPlan(a));
  async function change(target, patch) {
    const update = (rows) => rows.map((a) => a.job.id === target.job.id
      ? { ...a, plan: { ...a.plan, ...patch } } : a);
    if (!sample) return persist(update);
    setExample(update);
    return true;
  }
  return (
    <section className="progress" aria-label="Application dashboard">
      <div className="plan-line">
        <h2>{sample ? "Example dashboard" : "Application overview"}</h2>
        <div className="row wrap">
            <button className="link" disabled={busy} onClick={() => { edit(null); setExample(sample ? null : sampleProgress(now)); }}>
              {sample ? "Exit example" : "Show example"}
            </button>
          <select aria-label="Application reporting period" value={days} onChange={(e) => setDays(+e.target.value)}>
            <option value={0}>All time</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </div>
      </div>
      {sample && <p className="example-note">Fictional applications. Changes to this example are temporary.</p>}
      <div className="panel measures" aria-live="polite">
        <div><span>Confirmed</span><strong>{stats.total}</strong><small>Applications</small></div>
        <div><span>Response rate</span><strong>{stats.rate === null ? "—" : stats.rate + "%"}</strong>
          <small>{stats.total ? stats.responses + " of " + stats.total + " received a reply" : "No submissions yet"}</small></div>
        <div><span>Reached interview</span><strong>{stats.interviewed}</strong><small>{stats.interviewing} in progress</small></div>
        <div><span>Offers</span><strong>{stats.offers}</strong><small>Roles with an offer</small></div>
      </div>
      <details className="measure-help">
        <summary>How these numbers work</summary>
        <p>Totals use the first recorded confirmation date in India. Each confirmed application counts once.
          An assessment, interview, offer or rejection counts as a response. A receipt or withdrawal alone does not.
          Interview and offer totals include past stages. Reversed email updates are excluded.
          Upcoming tasks below always include all active applications.</p>
      </details>
      <div className="action-grid">
        <section className="panel">
          <h3><CalendarDays />Interviews <span>{interviews.length} active</span></h3>
          {!interviews.length && <p>Move an application to Interview to plan your rounds.</p>}
          {interviews.map(({ app, completed, next }) => (
            <div className="activity" key={app.job.id}>
              <button className="activity-main" onClick={() => edit(app.job.id)}>
                <strong>{app.job.company}</strong>
                <small>{app.job.title}</small>
                <span>{completed} completed · {next ? next.title + " · " + display(next.date) : "Plan next round"}</span>
              </button>
              <button className="icon" aria-label={"Edit interview for " + app.job.company}
                onClick={() => edit(app.job.id)}><ChevronRight /></button>
            </div>
          ))}
        </section>
        <section className="panel">
          <h3><CalendarCheck />Follow-ups <span>{due} due</span></h3>
          {!queue.length && <p>No follow-ups scheduled. Use Plan on an active application to add one.</p>}
          {queue.map(({ app, task }) => (
            <div className="activity" key={app.job.id}>
              <button className="activity-main" onClick={() => edit(app.job.id)}>
                <strong>{app.job.company}</strong>
                <small>{app.job.title}</small>
                <span className={task.date < today ? "late-task" : ""}>
                  {task.date < today ? "Overdue · " : task.date === today ? "Today · " : ""}
                  {display(task.date)}{task.suggested && " · Suggested"}
                </span>
                {task.note && <small>{task.note}</small>}
              </button>
              <button className="outline done" aria-label={"Mark follow-up done for " + app.job.company}
                onClick={() => change(app, { followUp: { ...task, done: true } })}>
                <Check />Done
              </button>
            </div>
          ))}
          <small>Suggested seven days after confirmation while awaiting a reply. Dates use IST.</small>
        </section>
      </div>
      <section className="panel plan-list">
        <h3>Active applications</h3>
        {!eligible.length && <p>Confirm a submission in Applications to start planning.</p>}
        {eligible.map((app) => (
          <div className="plan-line" key={app.job.id}>
            <span>{app.job.company} · {app.job.title} · {app.status}</span>
            <button className="outline" onClick={() => edit(app.job.id)}>Plan</button>
          </div>
        ))}
      </section>
      {current && (
        <Modal title={"Plan · " + current.job.company} close={() => edit(null)}>
          <Planner key={current.status + JSON.stringify(current.plan)} busy={busy} error={error} app={current} today={today} close={() => edit(null)} save={(plan) => change(current, plan)} />
        </Modal>
      )}
    </section>
  );
}
