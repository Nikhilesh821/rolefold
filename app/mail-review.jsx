import { useEffect, useRef, useState } from "react";
import { authorize, checkGoogle, loadGoogle, parseEmail, readGmail, validClient } from "./mail-input.mjs";
import { invalidUpdate, recorded, recordMail, suggest } from "./mail-status.mjs";
import { confirmed } from "./handoff.mjs";

function Review({ item, apps, change, busy, skip }) {
  const [id, select] = useState(item.selected);
  const [status, stage] = useState(item.status);
  const [sent, date] = useState("");
  const [verified, confirm] = useState(false);
  const app = apps.find((a) => a.job.id === id);
  const problem = invalidUpdate(app, item, status);
  const submittedAt = Date.parse(sent);
  return <article className="panel block">
    <strong>{item.subject || "No subject"}</strong>
    <small>{item.from} · {new Date(item.date).toLocaleString()}</small>
    <p>{item.excerpt}</p>
    <label>Application
      <select value={id} onChange={(e) => { select(e.target.value); confirm(false); date(""); }}>
        <option value="">Select a job</option>
        {apps.map(({job}) => <option key={job.id} value={job.id}>{job.company} · {job.title} · {job.remoteId}</option>)}
      </select>
    </label>
    <label>Email outcome
      <select value={status} onChange={(e) => { stage(e.target.value); confirm(false); }}>
        <option value="">Unclear — review manually</option>
        {confirmed.map((s) => <option key={s}>{s}</option>)}
      </select>
    </label>
    {app && !app.applied && <label>Actual application time
      <input type="datetime-local" value={sent} onChange={(e) => { date(e.target.value); confirm(false); }} />
    </label>}
    {problem && <small>{problem}</small>}
    <label className="check"><input type="checkbox" checked={verified} onChange={(e) => confirm(e.target.checked)} />
      I verified the sender, job, submission and result.</label>
    <div className="actions">
      <button className="primary" disabled={busy || !verified || !!problem || (!app?.applied && !submittedAt)}
        onClick={async () => {
          if (await change((rows) => recordMail(rows, { jobId: id, message: item, verified, status, submittedAt }))) skip();
        }}>Record outcome</button>
      <button onClick={skip}>Dismiss</button>
    </div>
  </article>;
}

export function MailReview({ apps, change, busy }) {
  const [items, show] = useState([]);
  const [info, notify] = useState("");
  const [client, setClient] = useState(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "");
  const [days, setDays] = useState(90);
  const [loaded, ready] = useState(false);
  const [reading, wait] = useState(false);
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  function clear() {
    active.current?.abort();
    show([]);
    wait(false);
    notify("");
  }
  async function scan(read) {
    clear();
    const controller = new AbortController();
    active.current = controller;
    wait(true);
    try {
      const { rows, limited, verified } = await read(controller.signal);
      if (controller.signal.aborted) return;
      if (verified) { notify("Gmail connected. No messages were read."); return; }
      const messages = await Promise.all(rows.map((row) => suggest(row, apps)));
      if (controller.signal.aborted) return;
      const unique = [...new Map(messages.map((m) => [m.key, m])).values()]
        .filter((m) => !recorded(apps, m.key));
      show(unique);
      notify(unique.length + " to review" + (limited ? " · Scan limit reached" : ""));
    } catch (error) {
      if (!controller.signal.aborted) notify(error.message || "Message could not be read.");
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  return <details className="mail-panel panel block" onToggle={(e) => { if (!e.currentTarget.open) clear(); }}>
    <summary>Review email updates</summary>
    <small>Nothing changes without your review. The history stores the outcome, time and a duplicate check, not the message body. Dates entered here use device time.</small>
    {apps.length > 0 && <form className="records" onSubmit={(e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget));
      scan(async () => ({ rows: [{ ...data, date: Date.parse(data.date), source: "Pasted email" }] }));
      e.currentTarget.reset();
    }}>
      <label>Sender<input required name="from" maxLength={240} /></label>
      <label>Received at<input type="datetime-local" required name="date" /></label>
      <label>Subject<input required name="subject" maxLength={350} /></label>
      <label>Message<textarea name="text" maxLength={12000} /></label>
      <button className="outline" disabled={reading}>Check pasted email</button>
      <label>Or import .eml<input type="file" accept=".eml" disabled={reading} onChange={(e) => {
        const file = e.target.files[0];
        if (file) scan(async () => ({ rows: [await parseEmail(file)] }));
        e.target.value = "";
      }} /></label>
    </form>}
    <details>
      <summary>Optional Gmail scan</summary>
      <p>Gmail read-only access covers the whole mailbox. This scan requests headers and snippets for up to 60 messages matching tracked companies over the selected period. No background sync. Access tokens stay in memory for this scan.</p>
      <label>Scan period<select value={days} disabled={reading} onChange={(e) => setDays(Number(e.target.value))}>
        {[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}
      </select></label>
      <label>Google web client ID<input disabled={reading} value={client} onChange={(e) => setClient(e.target.value.trim())} /></label>
      <small>Use a web client with the Gmail API enabled and this authorized origin · {globalThis.location?.origin}. Never paste a secret.</small>
      {loaded && <button className="outline" disabled={!validClient(client) || reading} onClick={() =>
        scan(async (signal) => {
          await checkGoogle(await authorize(client, signal), signal);
          return { verified: true };
        })}>Test connection only</button>}
      <button className="outline" disabled={!validClient(client) || reading || (loaded && !apps.length)} onClick={async () => {
        if (!loaded) {
          try { await loadGoogle(); ready(true); } catch (e) { notify(e.message); }
          return;
        }
        scan(async (signal) => {
          const token = await authorize(client, signal);
          await checkGoogle(token, signal);
          return readGmail(token, apps, signal, fetch, days);
        });
      }}>{loaded ? "Authorize and scan Gmail" : "Load Google sign-in"}</button>
      {!apps.length && <small>Prepare a packet before scanning. You can test the connection now.</small>}
      <p><a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Manage or revoke Google access</a></p>
    </details>
    <div className="actions"><span role="status">{reading ? "Reading…" : info}</span>
      <button onClick={clear}>Cancel and clear results</button>
    </div>
    <div className="records">{items.map((item) => <Review key={item.key} {...{ item, apps, change, busy }}
      skip={() => { show((list) => list.filter((m) => m.key !== item.key)); notify(""); }} />)}</div>
  </details>;
}
