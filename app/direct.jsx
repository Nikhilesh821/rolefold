import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { approvedBody, deliveryInfo, outcome, transmit, validTarget } from "./delivery.mjs";
import { insertApplication, prepareApplication, recheck } from "./handoff.mjs";
import { updateApps } from "./files.mjs";

function defaults(profile, questions) {
  const [first, ...last] = profile.name.trim().split(/\s+/);
  const values = { first, last: last.join(" "), email: profile.email, phone: profile.phone };
  return questions.map((q) => values[q.key] || "");
}

export function Direct({ profile, job, comparison, before, after, choice }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [questions, setQuestions] = useState([]);
  const [values, setValues] = useState([]);
  const [approval, approve] = useState(null);
  const [selected, select] = useState("");
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const agreement = useRef(null);
  if (!validTarget(job.board, job.remoteId) || job.summary) return null;
  const version = selected || choice;
  const file = version === "Original" ? before : after;
  const ready = !!choice && !!file?.blob && !(version === "Original" && comparison.original.superseded);
  const approved = ready && approval?.file === file && approval?.comparison === comparison &&
    approval?.values === values && approval?.job === job && approval?.version === version;
  async function load() {
    report(""); wait(true);
    try {
      const form = await deliveryInfo(job, token);
      setQuestions(form);
      setValues(defaults(profile, form));
    } catch (e) { report(e.message); }
    finally { wait(false); }
  }
  async function submit(event) {
    event.preventDefault();
    if (!approved || busy) return;
    wait(true); report("");
    let reserved = false;
    const current = () => agreement.current?.checked && agreement.current.closest("dialog")?.open;
    try {
      await recheck(job);
      if (!current()) throw Error("Review the updated packet again.");
      const answers = { "Full name": profile.name, Email: profile.email };
      const entry = prepareApplication({ job, profile, comparison, choice: version, file, answers, approved });
      const formSnapshot = questions.map((q, i) => ({ label: q.label, value: values[i] }));
      const reviewed = Object.fromEntries(questions.map((q, i) => [
        (i + 1) + ". " + q.label, q.kind === "resume" ? entry.filename : [values[i]].flat().join(", "),
      ]));
      const packet = { ...entry, answers: reviewed, job: { ...job, form: questions },
        attempt: crypto.randomUUID(), formSnapshot, status: "Confirmation pending", delivery: "pending",
        timeline: [{ status: "Confirmation pending", date: entry.date, detail: "Approved for one direct submission" }] };
      const body = await approvedBody(packet);
      if (!current()) throw Error("Approval expired. Review the packet again.");
      const saved = await updateApps(profile.revision, (apps) => insertApplication(apps, packet));
      reserved = true;
      const state = current() ? await transmit(job, body, token) : "blocked";
      if (state !== "pending") await updateApps(saved.revision, (apps) =>
        apps.map((a) => a.attempt === packet.attempt ? outcome(a, state) : a));
      router.push("/applications");
    } catch (e) {
      approve(null);
      if (reserved) router.push("/applications");
      else report(e.message || "Could not prepare this submission.");
    } finally { wait(false); }
  }
  return <details className="approval">
    <summary>Direct submission for authorized employers</summary>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>{job.company} · {job.title}</legend>
        <small>Requires an employer-authorized server. Use the manual packet above if you do not have access. Never enter an employer API key here.</small>
        <label>Rolefold delivery access token
          <input type="password" autoComplete="off" value={token} onChange={(e) => {
            setToken(e.target.value); setQuestions([]); approve(null); report("");
          }} />
        </label>
        {!questions.length ? <button className="outline" type="button" disabled={!token} onClick={load}>
          Check employer form</button> : <>
          <label>Résumé to send
            <select value={version || ""} onChange={(e) => { select(e.target.value); approve(null); }}>
              <option disabled value="">Waiting for verification</option>
              <option disabled={!before?.blob || comparison.original.superseded}>Original</option>
              <option disabled={!after?.blob}>Tailored</option>
            </select>
          </label>
          {questions.map((q, i) => {
            if (q.kind === "resume") return <small key={q.id}>{q.label} · {version} résumé</small>;
            const attrs = { required: q.required || ["first", "last", "email"].includes(q.key),
              value: q.kind === "multi" ? values[i] || [] : values[i],
              onChange: (e) => {
                const value = q.kind === "multi" ? Array.from(e.target.selectedOptions, (o) => o.value) : e.target.value;
                setValues(values.map((v, n) => n === i ? value : v)); approve(null);
              } };
            return <label key={q.id}>{q.label}{attrs.required && " *"}
              {q.description && <small>{q.description}</small>}
              {q.kind === "long" ? <textarea {...attrs} /> :
                q.kind === "text" ? <input {...attrs} readOnly={q.key === "email"} /> :
                <select {...attrs} multiple={q.kind === "multi"}>
                  {q.kind === "select" && <option value="">Select an answer</option>}
                  {q.opts.map((o) => <option key={o.label}>{o.label}</option>)}
                </select>}
            </label>;
          })}
          <label className="check"><input type="checkbox" ref={agreement} disabled={!ready} checked={!!approved}
            onChange={(e) => approve(e.target.checked ? { file, comparison, values, job, version } : null)} />
            I approve sending these answers and the selected résumé to {job.company} once via Greenhouse.</label>
          <button type="submit" className="primary" disabled={!approved}>Submit application to {job.company}</button>
        </>}
        {busy && <small role="status">Checking the request. Keep this window open.</small>}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </form>
  </details>;
}

export function Receipt({ app, change, busy }) {
  const [info, notify] = useState("");
  const [checking, wait] = useState(false);
  if (!app.attempt || app.status !== "Confirmation pending") return null;
  async function check(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const token = new FormData(form).get("token");
    form.reset(); wait(true);
    try {
      const result = await deliveryInfo(app.job, token, app.attempt);
      if (!["confirmed", "failed"].includes(result.state)) {
        notify("No final receipt. Check your email or the employer before taking further action.");
        return;
      }
      await change((apps) => apps.map((a) => a.attempt === app.attempt && a.status === "Confirmation pending"
        ? outcome(a, result.state, result.date) : a));
    } catch (err) { notify(err.message); }
    finally { wait(false); }
  }
  return <form onSubmit={check} className="block">
    <strong>Do not resubmit while receipt is unknown.</strong>
    <label>Rolefold delivery access token<input required type="password" name="token" autoComplete="off" /></label>
    <button className="outline" disabled={busy || checking}>Check saved receipt</button>
    {info && <small role="status">{info}</small>}
  </form>;
}
