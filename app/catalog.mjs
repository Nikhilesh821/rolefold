import { direct, employers, provider, webBoards } from "./boards.mjs";
import { refreshDue, sourceState } from "./discovery.mjs";
import { readSource } from "./sources.mjs";
const empty = (board) => ({
  board,
  success: 0,
  checked: 0,
  state: "pending",
  jobs: [],
  added: 0,
  removed: 0,
});
const table = Object.keys(employers);
export function nextSnapshot(prev, results, now) {
  if (!results)
    return {
      ...prev,
      state: "unavailable",
      checked: now,
      added: 0,
      removed: 0,
    };
  const originals = new Map(prev.jobs.map((x) => [x.id, x]));
  const seen = new Set();
  let added = 0;
  const jobs = [];
  for (const job of results) {
    if (seen.has(job.id)) continue;
    seen.add(job.id);
    const old = originals.get(job.id);
    if (prev.success && !old) added++;
    jobs.push({
      ...job,
      firstSeen: old?.firstSeen || now,
      baseline: old?.baseline ?? !prev.success,
    });
  }
  return {
    board: prev.board,
    checked: now,
    success: now,
    state: "ok",
    jobs,
    added,
    removed: prev.jobs.filter((x) => !seen.has(x.id)).length,
  };
}

const upsert = `INSERT INTO job_boards(board,checked,success,state,listings,added,removed)
  VALUES(?,?,?,?,?,?,?)
  ON CONFLICT(board) DO UPDATE SET
    checked=excluded.checked, success=excluded.success, state=excluded.state,
    listings=excluded.listings, added=excluded.added, removed=excluded.removed
  WHERE excluded.checked > job_boards.checked AND
    (excluded.state='ok' OR excluded.success >= job_boards.success)`;

export function initialize(db) {
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS refresh_history (
      id INTEGER PRIMARY KEY, started INTEGER NOT NULL, source TEXT NOT NULL,
      attempted INTEGER NOT NULL, succeeded INTEGER NOT NULL, failed INTEGER NOT NULL,
      importsChecked INTEGER NOT NULL, importsAvailable INTEGER NOT NULL, jobs INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS job_boards (
      board TEXT PRIMARY KEY, checked INTEGER NOT NULL, success INTEGER NOT NULL,
      state TEXT NOT NULL, listings TEXT NOT NULL, added INTEGER NOT NULL, removed INTEGER NOT NULL
    )`);
  return db;
}

export function loadBoards(db) {
  const records = new Map(db.prepare("SELECT * FROM job_boards").all().map(
    ({ listings, ...row }) => [row.board, { ...row, jobs: JSON.parse(listings) }],
  ));
  return table.map((board) => records.get(board) || empty(board));
}

// Reuse count rows for polling. Local writes change total_changes,
// while another connection (e.g. the daily worker) changes data_version.
// Evaluate expiry on every request, even if there have been no writes.
const summaries = new WeakMap();
function snapshots(db) {
  const version = db.prepare("PRAGMA data_version").get().data_version;
  const writes = db.prepare("SELECT total_changes() AS writes").get().writes;
  let cached = summaries.get(db);
  if (!cached || cached.version !== version || cached.writes !== writes) {
    const records = db.prepare(`SELECT board, checked, success, state, added, removed,
      json_array_length(listings) AS total, json_extract(listings, '$[0].reviewed') AS reviewed
      FROM job_boards`).all();
    const byBoard = new Map(records.map((record) => [record.board, record]));
    const rows = table.map((board) => byBoard.get(board) || empty(board));
    cached = { version, writes, rows };
    summaries.set(db, cached);
  }
  return cached;
}
export function catalogSummary(db, now = Date.now()) {
  return catalog(snapshots(db).rows, true, now);
}

// The response contains only the public feed and refresh counters. Never put
// candidate-specific responses in this cache. A new DB generation discards it.
export function catalogResponse(db, now = Date.now()) {
  const cache = snapshots(db);
  // Re-evaluate freshness using the same rules as the full catalog, even on
  // clock changes. Records and run history are immutable within a generation.
  const states = catalog(cache.rows, true, now).sources.map(s => s.state).join(",");
  let body = cache.body;
  if (!body || cache.states !== states) {
    const data = { ...catalog(loadBoards(db), false, now), history: history(db) };
    body = Buffer.from(JSON.stringify(data));
    cache.states = states;
    cache.body = body.length <= 16 * 1024 * 1024 ? body : undefined;
  }
  return new Response(body, { headers: {
    "Content-Type": "application/json", "Cache-Control": "no-store",
  } });
}

// Coalesce concurrent refreshes within the same Next.js server process.
const active = new WeakMap();
export async function refreshBoards(db, now, read) {
  return (await refreshRun(db, now, read)).rows;
}

export function history(db) {
  return db.prepare("SELECT * FROM refresh_history ORDER BY id DESC LIMIT 30").all();
}

export async function refreshRun(db, now = Date.now(), read = readSource, source = "browser") {
  if (active.has(db)) return active.get(db);
  const pending = scan(db, now, read, source);
  active.set(db, pending);
  try {
    return await pending;
  } finally {
    active.delete(db);
  }
}

async function scan(db, now, read, source) {
  const todo = loadBoards(db).filter((row) => refreshDue(row, now));
  // Count actual feed attempts separately from reused snapshots and local files.
  const importsChecked = todo.filter((row) => Object.hasOwn(webBoards, row.board)).length;
  const attempted = todo.length - importsChecked;
  const refresh = { attempted, succeeded: 0, failed: 0, cached: direct.length - attempted, importsChecked };
  const save = db.prepare(upsert);
  async function worker() {
    while (todo.length) {
      const previous = todo.shift();
      let row;
      try {
        const { jobs } = await read(previous.board);
        if (!Array.isArray(jobs) || jobs.some((job) => job.board !== previous.board))
          throw Error("Invalid board response");
        row = nextSnapshot(previous, jobs, now);
      } catch {
        // Keep the last successful baseline so a temporary outage never counts as a closure.
        row = nextSnapshot(previous, null, now);
      }
      if (!Object.hasOwn(webBoards, row.board)) {
        if (row.state === "ok") refresh.succeeded++;
        else refresh.failed++;
      }
      save.run(row.board, row.checked, row.success, row.state, JSON.stringify(row.jobs),
        row.added, row.removed);
    }
  }
  // Wait for every writer before releasing a shared run or closing the CLI database.
  const workers = await Promise.allSettled(Array.from({ length: 4 }, worker));
  const error = workers.find((w) => w.status === "rejected");
  if (error) throw error.reason;
  const rows = loadBoards(db);
  if (attempted || importsChecked || source !== "browser") {
    const result = catalog(rows, true, now);
    const imports = result.sources.filter((s) => Object.hasOwn(webBoards, s.board) && s.state === "ok");
    db.prepare("INSERT INTO refresh_history VALUES(NULL,?,?,?,?,?,?,?,?)").run(
      now, source, attempted, refresh.succeeded, refresh.failed, importsChecked, imports.length, result.active,
    );
    db.exec("DELETE FROM refresh_history WHERE id NOT IN (SELECT id FROM refresh_history ORDER BY id DESC LIMIT 30)");
  }
  return { rows, refresh };
}

export function catalog(rows, summary = false, now = Date.now()) {
  let count = 0;
  const jobs = [];
  const sources = rows.map((row) => {
    const reviewed = row.reviewed ?? row.jobs?.[0]?.reviewed;
    const state = Object.hasOwn(webBoards, row.board) && row.state !== "ok"
      ? "import" : sourceState({ ...row, reviewed }, now);
    const available = state === "ok" ? (row.total ?? row.jobs.length) : 0;
    count += available;
    if (!summary && state === "ok") {
      for (const job of row.jobs) jobs.push({ ...job, checked: row.success });
    }
    return {
      board: row.board, company: employers[row.board], provider: provider(row.board),
      state, reviewed, checked: row.checked, success: row.success, count: available,
      added: row.added, removed: row.removed,
    };
  });
  return {
    sources,
    active: count,
    responded: sources.filter((s) => s.state === "ok").length,
    checked: Math.max(0, ...sources.map((s) => s.checked)),
    ...(summary ? {} : { jobs }),
  };
}
