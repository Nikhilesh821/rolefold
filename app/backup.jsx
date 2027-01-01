import { useState } from "react";
import { exportVault, restoreVault } from "./files.mjs";
import { serverCopy } from "./backup.mjs";
import { download } from "./resume-file.mjs";

export function Backup({ restoring = false, done, cancel }) {
  const [remote, setRemote] = useState(false);
  const [busy, wait] = useState(false);
  const [message, report] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget, data = new FormData(form);
    report("");
    wait(true);
    try {
      if (restoring) {
        const file = remote ? await serverCopy(data.get("access")) : data.get("backup");
        await restoreVault(file, data.get("original"), data.get("alias"), data.get("password"));
        done();
      } else {
        const file = await exportVault();
        if (remote) await serverCopy(data.get("access"), file);
        else download(file, "Rolefold-" + new Date().toISOString().slice(0, 10) + ".rfbackup");
        report(remote ? "Encrypted backup saved on this server." : "Encrypted download started.");
        form.reset();
      }
    } catch (err) { report(err.message || "Backup unavailable."); }
    finally { wait(false); }
  }
  return <form className="panel block backup" onSubmit={submit}>
    <strong>{restoring ? "Restore a protected workspace" : "Back up saved workspace"}</strong>
    <p>Includes your saved profile, attachments, applications and bookmarks. Keep the original alias and passphrase separately.</p>
    <label className="check"><input type="checkbox" checked={remote} disabled={busy}
      onChange={(e) => { setRemote(e.target.checked); report(""); }} />Use this server instead of a file</label>
    {remote && <label>Private backup access key
      <input type="password" name="access" required autoComplete="off" />
      <small>Optional. One server key per protected workspace. Only the encrypted copy is transferred.</small>
    </label>}
    {restoring && <>
      {!remote && <label>Backup file<input type="file" name="backup" accept=".rfbackup" required /></label>}
      <label>Original alias<input name="original" required maxLength={40} /></label>
      <label>New alias if the original is taken<input name="alias" maxLength={40} /></label>
      <label>Original passphrase<input type="password" name="password" required autoComplete="off" minLength={12} /></label>
    </>}
    {message && <p role="status">{message}</p>}
    <div className="actions">
      <button className="primary" disabled={busy}>{busy ? "Working…" : restoring ? "Restore copy" :
        remote ? "Save to server" : "Download encrypted backup"}</button>
      <button type="button" disabled={busy} onClick={cancel}>Close</button>
    </div>
  </form>;
}
