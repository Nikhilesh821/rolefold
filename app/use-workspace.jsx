"use client";
import { useEffect, useState, useCallback } from "react";
import { storage, updateApps } from "./files.mjs";

export function useWorkspace() {
  const [record, load] = useState(null);
  const [error, report] = useState("");
  const [busy, saving] = useState(false);
  useEffect(() => {
    let active = true, request = 0;
    async function refresh(event) {
      if (event?.key && event.key !== "rolefold.profile.revision") return;
      const ticket = ++request;
      try {
        const next = await storage("personal");
        if (active && ticket === request) load(next || {});
      } catch {
        if (active) report("Could not load this workspace. Enable browser storage and retry.");
      }
    }
    refresh();
    window.addEventListener("storage", refresh);
    return () => { active = false; window.removeEventListener("storage", refresh); };
  }, []);
  const change = useCallback(async (transform) => {
    if (busy || !record?.p) return false;
    report("");
    saving(true);
    try {
      const next = await updateApps(record.revision ?? 0, transform);
      load(next);
      return true;
    } catch (e) {
      report(e.message || "Save failed. Reload and try again.");
      return false;
    } finally { saving(false); }
  }, [busy, record]);
  return { apps: record?.apps || [], ready: !!record, error, busy, change };
}
