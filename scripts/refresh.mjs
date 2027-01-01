// Run alongside the local app, or invoke once from a system scheduler.
// All input is public board data. No browser or candidate storage is accessed.
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { catalog, initialize, refreshRun } from "../app/catalog.mjs";
import { direct } from "../app/boards.mjs";

async function refresh(source) {
  mkdirSync(".rolefold", { recursive: true });
  const db = initialize(new DatabaseSync(".rolefold/listings.sqlite"));
  try {
    const run = await refreshRun(db, Date.now(), undefined, source);
    const result = catalog(run.rows, true);
    const failed = result.sources.filter((s) => direct.includes(s.board) && s.state !== "ok");
    console.log(JSON.stringify({
      time: new Date().toISOString(), jobs: result.active, available: result.responded,
      refresh: run.refresh,
      unavailableFeeds: failed.map((s) => s.board),
      importsNeeded: result.sources.filter((s) => !direct.includes(s.board) && s.state !== "ok").map((s) => s.board),
    }));
    return failed.length === 0 && run.refresh.failed === 0;
  } finally {
    db.close();
  }
}

const daily = process.argv.includes("--daily");
do {
  const next = Date.now() + 86400000;
  try {
    const success = await refresh(daily ? "daily" : "command");
    if (!success && daily) {
      // Give failed feeds one retry after cooldown. Healthy boards stay cached.
      await delay(60000);
      await refresh("retry");
    } else if (!success) process.exitCode = 1;
  } catch (error) {
    console.error("Catalog refresh failed", error.message);
    if (!daily) process.exitCode = 1;
  }
  if (daily) await delay(Math.max(0, next - Date.now()));
} while (daily);
