"use client";
import { useEffect, useState } from "react";
import { enterVault, lock, requiresUnlock } from "./files.mjs";

export function Workspace({ children }) {
  const [mode, setMode] = useState("loading");
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    requiresUnlock().then((locked) => setMode(locked ? "unlock" : "local"))
      .catch(() => setMode("local"));
    function otherTab(e) {
      if (e.key === "rolefold.lock") { lock(); setMode("unlock"); }
    }
    window.addEventListener("storage", otherTab);
    return () => window.removeEventListener("storage", otherTab);
  }, []);
  useEffect(() => {
    if (mode !== "private") return;
    let timer;
    function close() { lock(); setMode("unlock"); }
    function reset() { clearTimeout(timer); timer = setTimeout(close, 15 * 60 * 1000); }
    reset();
    const events = ["keydown", "pointerdown", "scroll"];
    for (const e of events) window.addEventListener(e, reset, true);
    window.addEventListener("pagehide", close);
    return () => {
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, reset, true);
      window.removeEventListener("pagehide", close);
    };
  }, [mode]);

  if (mode === "loading") return <main>Opening workspace…</main>;
  if (mode === "local" || mode === "private") return <>
    <div className="privacy-bar">
      {mode === "local" ? <>Unprotected on this browser
        <button onClick={() => setMode("protect")}>Protect workspace</button></> :
        <>Protected · Locks after 15 minutes idle
          <button onClick={() => { lock(); setMode("unlock"); }}>Lock now</button></>}
    </div>
    {children}
  </>;
  const creating = mode !== "unlock";
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    report("");
    if (creating && fields.get("password") !== fields.get("repeat")) {
      report("Passphrases do not match.");
      return;
    }
    wait(true);
    try {
      await enterVault(fields.get("alias"), fields.get("password"), creating);
      setMode("private");
    } catch (e) { report(e.message); }
    finally { wait(false); }
  }
  return <main className="unlock">
    <form key={mode} className="panel block" onSubmit={submit}>
      <h1>{creating ? "Protect workspace" : "Unlock Rolefold"}</h1>
      <p>{mode === "protect" ? "Move the saved profile, applications, attachments and bookmarks into an encrypted workspace on this device." :
        creating ? "Start a separate, empty workspace in this browser." : "Use your local alias and passphrase on this device."}</p>
      <small>The alias is visible in browser storage. Use a nickname. There is no password recovery or cloud backup. Reloading locks a protected workspace.</small>
      <label>Workspace alias<input required maxLength={40} name="alias" autoComplete="username" /></label>
      <label>Passphrase<input required minLength={12} type="password" name="password" autoComplete={creating ? "new-password" : "current-password"} /></label>
      {creating && <label>Repeat passphrase<input required type="password" name="repeat" autoComplete="new-password" /></label>}
      {error && <span role="alert">{error}</span>}
      <button className="primary" disabled={busy}>{creating ? "Create protected workspace" : "Unlock"}</button>
      <button type="button" disabled={busy} onClick={() => {
        report(""); setMode(mode === "protect" ? "local" : creating ? "unlock" : "create");
      }}>{mode === "protect" ? "Cancel" : creating ? "Back to unlock" : "Create separate workspace"}</button>
    </form>
  </main>;
}
