"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { blank } from "./engine.mjs";
import { storage } from "./files.mjs";
import { Profile } from "./view.jsx";

export default function Home() {
  const [initial, setInitial] = useState(null);
  const [message, notify] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    storage("personal")
      .then((w) => { if (active) setInitial({ ...blank, ...w?.p }); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  async function save(profile) {
    try {
      await storage("personal", { p: profile });
      notify("Profile saved in this browser.");
    } catch {
      notify("Unable to save. Check your browser storage settings and retry.");
    }
  }

  return (
    <>
      <header>
        <div className="nav">
          <div className="brand"><img src="/favicon.svg" alt="" />Rolefold</div>
          <small>My workspace</small>
        </div>
      </header>
      <main>
        {failed ? (
          <p role="alert">Cannot load the profile. Enable browser storage and reload.</p>
        ) : initial ? (
          <Profile initial={initial} save={save} notify={notify} />
        ) : <p role="status">Loading profile…</p>}
        {message && (
          <div className="toast" role="status">
            {message}
            <button aria-label="Dismiss" onClick={() => notify("")}><X /></button>
          </div>
        )}
      </main>
    </>
  );
}
