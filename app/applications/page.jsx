"use client";
import { Receipt } from "../direct.jsx";
import { MailReview } from "../mail-review.jsx";
import { undoMail } from "../mail-status.mjs";
import Link from "next/link";
import { useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import { useWorkspace } from "../use-workspace.jsx";
import { changeOutcome, makePacket, confirmed, unconfirmed } from "../handoff.mjs";
import { download } from "../resume-file.mjs";
import { timestamp } from "../discovery.mjs";

function Application({ app, change, busy }) {
  const { job, status } = app;
  const [next, setNext] = useState("");
  const [confirmedSent, attest] = useState(false);
  const [warning, warn] = useState("");
  const options = app.applied ? confirmed : [...unconfirmed.slice(1), "Applied"];
  async function packet() {
    try { download(await makePacket(app), "Rolefold-" + job.id + ".zip"); }
    catch { warn("Download failed. Check your browser storage and try again."); }
  }
  return (
    <article className="panel block">
      <div><small>{job.company} · {job.city} · Job ID {job.remoteId ?? job.id}</small><h2>{job.title}</h2></div>
      <strong>{status} · {timestamp(app.applied || app.date)}</strong>
      {app.confirmation && <small>{app.confirmation}</small>}
      <small>{app.choice} · Original {app.a == null ? "—" : app.a + "%"} · Tailored {app.b == null ? "—" : app.b + "%"}</small>
      <div className="actions">
        <button className="outline" onClick={packet}><Download />Download packet</button>
        <a className="primary" href={job.link} target="_blank" rel="noreferrer">Employer site <ExternalLink /></a>
      </div>
      {warning && <span role="alert">{warning}</span>}
      <Receipt {...{ app, change, busy }} />
      <details><summary>Approved answers and history</summary>
        {Object.entries(app.answers).map(([q,v]) => <p key={q}>{q} · {v || "—"}</p>)}
        <ol>{app.timeline.map((event, i) => <li key={i}>{timestamp(event.date)} · {event.status}{event.reverted ? " (reversed)" : ""}</li>)}</ol>
      </details>
      <label>Update status
        <select value={next} onChange={(e) => { setNext(e.target.value); attest(false); }}>
          <option value="">Select an outcome</option>
          {options.filter((s) => s !== status).map((s) => <option key={s}>{s}</option>)}
        </select>
      </label>
      {!app.applied && next === "Applied" &&
        <label className="check"><input type="checkbox" checked={confirmedSent} onChange={(e) => attest(e.target.checked)} />
          I submitted this application on the employer site.</label>}
      <div className="actions">
        <button className="primary" disabled={busy || !next || (!app.applied && next === "Applied" && !confirmedSent)}
          onClick={() => change((apps) => apps.map((a) => a.job.id === job.id ?
            changeOutcome(a, next, { attested: confirmedSent }) : a))}>Save status</button>
        {app.timeline.at(-1)?.mailKey && <button disabled={busy}
          onClick={() => change((apps) => apps.map((a) => a.job.id === job.id ? undoMail(a) : a))}>Undo email update</button>}
        <button disabled={busy} onClick={() => {
          if (window.confirm("Delete the local packet and its history? This cannot withdraw an application."))
            change((apps) => apps.filter((a) => a.job.id !== job.id));
        }}>Delete local record</button>
      </div>
    </article>
  );
}

export default function Applications() {
  const { apps, change, ready, busy, error } = useWorkspace();
  return <main>
    <div className="title"><h1>Applications</h1></div>
    <p>Manual packets stay on this device. Confirm only completed submissions. Direct submissions require a receipt.</p>
    {error && <p role="alert">{error}</p>}
    {ready && <MailReview {...{ apps, change, busy }} />}
    {!ready ? <p>Loading…</p> : !apps.length ?
      <p className="panel block">No packets yet. Select an eligible job, then Tailor résumé and Review application packet. <Link href="/">Find jobs</Link></p> :
      <div className="records">{apps.map((app) =>
        <Application key={app.job.id + app.status + app.date} {...{ app, change, busy }} />)}</div>}
  </main>;
}
