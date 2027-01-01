import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { initialize, refreshRun, catalog } from "../app/catalog.mjs";
import { direct } from "../app/boards.mjs";
import { needsRefresh } from "../app/discovery.mjs";
import { readSource } from "../app/sources.mjs";

const now = Date.now();
function fixture(t) {
  const db = initialize(new DatabaseSync(":memory:"));
  t.after(() => db.close());
  return db;
}

test("cold, cached and partial refreshes distinguish actual reads from available data", async (t) => {
  const db = fixture(t);
  const read = async (board) => {
    if (!direct.includes(board) || board === "stripe") throw Error("offline");
    return { jobs: [] };
  };
  const cold = await refreshRun(db, now, read);
  assert.deepEqual(cold.refresh, { attempted: 96, succeeded: 95, failed: 1, cached: 0, importsChecked: 4 });
  assert.equal(catalog(cold.rows, true, now).responded, 95);
  const cached = await refreshRun(db, now + 50000, read);
  assert.deepEqual(cached.refresh, { attempted: 0, succeeded: 0, failed: 0, cached: 96, importsChecked: 0 });
  const retry = await refreshRun(db, now + 60000, async (board) =>
    board === "stripe" ? { jobs: [] } : read(board));
  assert.deepEqual(retry.refresh, { attempted: 1, succeeded: 1, failed: 0, cached: 95, importsChecked: 4 });
  assert.equal(catalog(retry.rows, true, now + 60000).responded, 96);
});

test("a reviewed import expiring during cooldown can be replaced immediately", async (t) => {
  const db = fixture(t);
  const read = async (board, reviewed) => ({ jobs: board === "accenture"
    ? [{ board, id: "accenture-12345", reviewed }] : [] });
  const first = await refreshRun(db, now, (b) => read(b, now - 36 * 3600000 + 1000));
  const stale = catalog(first.rows, false, now + 1001);
  assert.equal(stale.active, 0);
  assert.ok(needsRefresh(stale, now + 1001));
  const next = await refreshRun(db, now + 1001, (b) => read(b, now + 1001));
  assert.equal(next.refresh.importsChecked, 1);
  assert.equal(catalog(next.rows, false, now + 1001).active, 1);
});

test("overlapping refreshes share one real set of reads and counters", async (t) => {
  const db = fixture(t);
  let calls = 0;
  const read = async () => { calls++; return { jobs: [] }; };
  const [a,b] = await Promise.all([refreshRun(db, now, read), refreshRun(db, now, read)]);
  assert.equal(calls, 100);
  assert.equal(a.refresh.succeeded, 96);
  assert.deepEqual(a,b);
});

test("a partially corrupt provider response cannot silently retire existing postings", async () => {
  await assert.rejects(readSource("BoschGroup", async () => Response.json({ content: [{ visibility: "PUBLIC" }] })));
});
