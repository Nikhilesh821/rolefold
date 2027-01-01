import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { updateApps } from "./files.mjs";
import { insertApplication, prepareApplication, recheck } from "./handoff.mjs";

export function Approval({ profile, job, comparison, before, after, choice }) {
  const [answers, setAnswers] = useState({
    "Full name": profile.name, Email: profile.email, Phone: profile.phone,
    "Available from": profile.start, "Why this role?": "",
  });
  const [verifiedPosting, verifyPosting] = useState(false);
  const [selected, select] = useState("");
  const [approval, approve] = useState(null);
  const [state, setState] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();
  const form = useRef(null);
  const agreement = useRef(null);
  const version = selected || choice;
  const file = version === "Original" ? before : after;
  const ready = (!job.summary || verifiedPosting) && !!choice && !!file?.blob && !(version === "Original" && comparison.original.superseded);
  const approved = ready && approval?.file === file && approval?.answers === answers && approval?.comparison === comparison;

  async function save(event) {
    event.preventDefault();
    const element = form.current;
    if (!approved || state) return;
    setState("saving");
    setError("");
    try {
      await recheck(job);
      if (!element.isConnected || !element.closest("dialog")?.open) return;
      if (!agreement.current?.checked)
        throw Error("The draft changed. Review it again.");
      const entry = prepareApplication({ job, profile, comparison, choice: version, file, answers, approved, verifiedPosting });
      await updateApps(profile.revision, (apps) => insertApplication(apps, entry));
      router.push("/applications");
    } catch (err) {
      approve(null);
      verifyPosting(false);
      setState("");
      setError(err.message);
    }
  }

  return (
    <details className="approval">
      <summary>Review application packet</summary>
      <form ref={form} onSubmit={save}>
        <fieldset disabled={!!state}>
          <legend>Manual submission · {job.company}</legend>
          <label>Attachment
            <select value={version || ""} onChange={(e) => { select(e.target.value); approve(null); }}>
              <option disabled value="">Waiting for verification</option>
              <option disabled={!before?.blob || comparison.original.superseded}>Original</option>
              <option disabled={!after?.blob}>Tailored</option>
            </select>
          </label>
          {Object.entries(answers).map(([label, value]) => (
            <label key={label}>{label}
              <input value={value || ""} required={label === "Full name" || label === "Email"}
                readOnly={label === "Email"} maxLength={1500}
                onChange={(e) => setAnswers({ ...answers, [label]: e.target.value })} />
            </label>
          ))}
          <small>Review the résumé above. Complete employer questions and consent on the employer website. Saving keeps a copy in this browser and does not apply.</small>
          {job.summary && <label className="check"><input type="checkbox" checked={verifiedPosting} required
            onChange={(e) => { verifyPosting(e.target.checked); approve(null); }} />
            I reopened the employer posting and verified it is active and matches this summary.</label>}
          <label className="check"><input ref={agreement} type="checkbox" checked={!!approved} disabled={!ready}
            onChange={(e) => approve(e.target.checked ? { file, answers, comparison } : null)} />
            I approve these answers and the selected attachment.</label>
          <button className="primary" disabled={!approved}>{state ? "Checking posting…" : "Save approved packet"}</button>
          {error && <p role="alert">{error}</p>}
        </fieldset>
      </form>
    </details>
  );
}
