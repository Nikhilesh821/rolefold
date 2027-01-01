import { Direct } from "./direct.jsx";
import { Approval } from "./approval.jsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, RotateCcw, X } from "lucide-react";
import { storage } from "./files.mjs";
import { isCurrent } from "./discovery.mjs";
import { additionsFor, canAddEmail, compare, defaults, recommend } from "./resume.mjs";
import { download, prepareFile } from "./resume-file.mjs";
import "./resume.css";

function useCheckedFile(version, upload) {
  const [result, setResult] = useState(null);
  const { text, issues } = version;
  const blocked = issues.length > 0;
  useEffect(() => {
    if (blocked) return;
    let active = true;
    prepareFile(text, upload).then(
      (blob) => { if (active) setResult({ text, upload, blob }); },
      () => { if (active) setResult({ text, upload, error: "Could not read this file back reliably. Check the source in Profile." }); },
    );
    return () => { active = false; };
  }, [text, upload, blocked]);
  if (blocked) return { error: issues.join(" ") };
  return result?.text === text && result.upload === upload ? result : null;
}

function Version({ name, version, file, onSave, format }) {
  const { count, score, evidence } = version;
  return (
    <section className="resume-version" aria-label={name}>
      <div><strong>{name}</strong><b>{score === null ? "—" : score + "%"}</b></div>
      <small>{score === null ? "No recognized criteria" : count + " of " + evidence.length + " criteria covered"}</small>
      <progress aria-label={name + " coverage"} value={score ?? 0} max="100" />
      <pre tabIndex={0} aria-label={name + " text"}>{version.text}</pre>
      <small role="status" className={file?.error ? "resume-alert" : ""}>
        {file?.error || (file ? "File text verified" : "Checking file text…")}
      </small>
      <button className="outline" disabled={!file?.blob} onClick={() => onSave(file.blob, name, format)}>
        <Download />{name} {format}
      </button>
    </section>
  );
}

function Editor({ job, profile, close }) {
  const dialog = useRef(null);
  const [history, setHistory] = useState([defaults]);
  const [warning, setWarning] = useState("");
  const options = history.at(-1);
  const edit = (patch) => setHistory((old) => [...old.slice(-29), { ...old.at(-1), ...patch }]);
  const choices = useMemo(() => additionsFor(profile, job), [profile, job]);
  const comparison = useMemo(() => compare(profile, job, options), [profile, job, options]);
  const { original, tailored, changes } = comparison;
  const before = useCheckedFile(original, profile.file);
  const after = useCheckedFile(tailored);
  const choice = before && after && recommend(comparison, { original: before, tailored: after });
  const gaps = tailored.evidence.filter((row) => !row.line).map((row) => row.key);
  const format = /\.pdf$/i.test(profile.file?.name) ? "PDF" : "DOCX";
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  async function save(blob, name, extension) {
    const element = dialog.current;
    try {
      const latest = await storage("personal");
      if (!element.open) return;
      if (!latest?.p || (latest.revision ?? 0) !== profile.revision || !isCurrent(job)) {
        setWarning("Profile or posting changed. Reload Jobs before exporting.");
        return;
      }
      const company = job.company.replace(/[^\p{L}\p{N}-]+/gu, "_").slice(0, 60);
      download(blob, company + "_" + name + "." + extension.toLowerCase());
    } catch {
      setWarning("Could not check your saved profile. Reload Jobs and try again.");
    }
  }

  return (
    <dialog className="resume-review" ref={dialog} onCancel={close} aria-labelledby="resume-title">
      <div className="resume-top">
        <div><h2 id="resume-title">Compare résumés</h2><small>{job.title} · {job.company}</small></div>
        <button className="outline" aria-label="Close comparison" onClick={close}><X /></button>
      </div>
      <div className="resume-body">
        <div className="resume-options">
          <label><input type="checkbox" checked={options.order}
            onChange={(e) => edit({ order: e.target.checked })} />Prioritize relevant skills and projects</label>
          <label><input type="checkbox" checked={options.concise}
            onChange={(e) => edit({ concise: e.target.checked })} />Shorten bullet wording</label>
          {canAddEmail(profile) && <label>
            <input type="checkbox" checked={options.includeEmail}
              onChange={(e) => edit({ includeEmail: e.target.checked })} />Include my verified email
          </label>}
          <button disabled={history.length < 2} onClick={() => setHistory((old) => old.slice(0, -1))}>
            <RotateCcw />Undo
          </button>
        </div>
        {choices.length > 0 && (
          <fieldset className="resume-options">
            <legend>Include only skills you can demonstrate from your profile</legend>
            {choices.map((key) => <label key={key}>
              <input type="checkbox" checked={options.additions.includes(key)}
                onChange={(e) => edit({ additions: e.target.checked ?
                  [...options.additions, key] : options.additions.filter((item) => item !== key) })} />
              {key}
            </label>)}
          </fieldset>
        )}
        <div className="resume-info" aria-live="polite">
          <strong>{!before || !after ? "Checking documents…" : choice ? "Recommended · " + choice : "Review needed"}</strong>
          <span>{tailored.score === null ? "The posting has no recognized skills to score." :
            "Skill coverage target 85% · " + (tailored.score >= 85 ? "Reached" : "Below target")}</span>
          {original.superseded && <small>The original predates your verified edits. Only the updated draft can be recommended.</small>}
          {choice === "Original" && after?.blob && original.score === tailored.score &&
            <small>Equal coverage. The original wins a tie when both files pass.</small>}
          {gaps.length > 0 && <div>Missing in the draft — {gaps.join(", ")}</div>}
          <small>{changes.join(" ") || "No automatic changes. The verified wording already fits the available rules."}</small>
        </div>
        <details className="resume-evidence">
          <summary>Compare supporting evidence ({tailored.evidence.length})</summary>
          <small>Each recognized requirement or alternative group counts once. This is a local checklist, not an employer ATS score.</small>
          {tailored.evidence.map(({ key, line }, i) => (
            <div key={key}><strong>{key}</strong>
              <span>Original · {original.evidence[i].line || "Missing"}</span>
              <span>Tailored · {line || "Missing"}</span>
            </div>
          ))}
        </details>
        {warning && <p role="alert">{warning}</p>}
        <div className="resume-pair">
          <Version name="Original" version={original} file={before} onSave={save} format={format} />
          <Version name="Tailored" version={tailored} file={after} onSave={save} format="DOCX" />
        </div>
        <Approval {...{ profile, job, comparison, before, after, choice }} />
        <Direct {...{ profile, job, comparison, before, after, choice }} />
        <small>Review both versions before use. Downloads stay on this device. Closing discards these draft choices and leaves Profile unchanged.</small>
      </div>
    </dialog>
  );
}

export function ResumeReview({ profile, job }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="primary resume-start" onClick={() => setOpen(true)}><FileText />Tailor résumé</button>
      {open && <Editor job={job} profile={profile} close={() => setOpen(false)} />}
    </>
  );
}
