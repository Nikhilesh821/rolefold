"use client";

import { useEffect, useState, useRef } from "react";
import { X } from "lucide-react";
import { blank } from "../engine.mjs";
import { storage } from "../files.mjs";
import { Profile } from "../view.jsx";

export default function ProfilePage() {
  const [initial, setInitial] = useState(null);
  const [message, notify] = useState("");
  const revision = useRef(0);
  const [saving, setSaving] = useState(false);
  const [reset, setReset] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    storage("personal")
      .then((w) => {
        if (!active) return;
        revision.current = w?.revision ?? 0;
        setInitial({ ...blank, ...w?.p });
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  async function save(profile) {
    if (saving) return;
    setSaving(true);
    notify("");
    try {
      const record = await storage("personal", profile, revision.current);
      revision.current = record.revision;
      if (profile === null) {
        setInitial({ ...blank });
        setReset((n) => n + 1);
      }
      notify(profile ? "Profile saved in this browser." : "Profile, résumé and applications cleared from this browser.");
      // Notify other tabs using only a revision number, never profile data.
      try {
        localStorage.setItem("rolefold.profile.revision", String(record.revision));
      } catch {
        notify((profile ? "Profile saved." : "Profile cleared.") + " Reload other tabs to see this change.");
      }
    } catch (error) {
      notify(/^(Another tab|Download your packets)/.test(error?.message) ? error.message :
        "Could not update the profile. Check your browser storage settings and retry.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main>
      {failed ? (
        <p role="alert">Cannot load the profile. Enable browser storage and reload.</p>
      ) : initial ? (
        <Profile key={reset} initial={initial} saving={saving} save={save} notify={notify} />
      ) : <p role="status">Loading profile…</p>}
      {message && (
        <div className="toast" role="status">
          {message}
          <button aria-label="Dismiss" onClick={() => notify("")}><X /></button>
        </div>
      )}
    </main>
  );
}
