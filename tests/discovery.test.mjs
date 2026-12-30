import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { employers, provider } from "../app/boards.mjs";
import { initialize, catalog, loadBoards, refreshBoards } from "../app/catalog.mjs";
import { normalize, readSource } from "../app/sources.mjs";
import { currentCatalog, fetchCatalog, filterJobs, isNew, jobType, needsRefresh, workMode } from "../app/discovery.mjs";
import { GET, POST } from "../app/api/discovery/route.js";

const now = Date.UTC(2026, 4, 10);
const minute = 60_000;
const hour = 60 * minute;
const gh = {
  id: 123, title: "Backend Engineer", location: { name: "Bengaluru, India" },
  absolute_url: "https://example.invalid/roles/123",
  content: "&lt;p&gt;Build Python &amp; SQL tools.&lt;/p&gt;",
  updated_at: "2026-05-07T08:00:00Z",
};
const ash = {
  id: "abcd1234-0123-1234-abcd-1234abcd5678", title: "ML Engineer Intern",
  jobUrl: "https://example.invalid/roles/ml", location: "New York",
  secondaryLocations: [{ location: "Gurgaon" }], workplaceType: "Remote",
  publishedAt: "2026-05-08T08:00:00Z", isListed: true,
};
const first = normalize("stripe", gh);
const second = normalize("certa", ash);

function database(t) {
  const db = initialize(new DatabaseSync(":memory:"));
  t.after(() => db.close());
  return db;
}
function listing(...jobs) {
  return async (board) => ({ jobs: jobs.filter((job) => job.board === board) });
}

test("only configured public boards can be queried, using GET without cookies or redirects", async () => {
  const calls = [];
  const request = async (url, init) => {
    calls.push(url);
    assert.equal(init.method, "GET");
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.deepEqual(init.headers, { Accept: "application/json" });
    assert.equal(init.body, undefined);
    return Response.json({ jobs: [] });
  };
  assert.equal(Object.keys(employers).length, 100);
  assert.equal(Object.keys(employers).filter((id) => provider(id) === "Ashby").length, 11);
  for (const id of ["constructor", "__proto__", "../stripe", "https://example.invalid"])
    await assert.rejects(readSource(id, request), /Unknown employer/);
  await readSource("stripe", request);
  await readSource("certa", request);
  assert.deepEqual(calls, [
    "https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true",
    "https://api.ashbyhq.com/posting-api/job-board/certa",
  ]);
});

test("Greenhouse jobs are deduplicated and rendered as plain text", async () => {
  const result = await readSource("stripe", async () => Response.json({
    jobs: [gh, gh, null, { ...gh, id: 456, location: { name: "London" } }],
  }));
  assert.deepEqual(result.jobs, [first]);
  assert.equal(first.description, "Build Python & SQL tools.");
  assert.equal(first.company, "Stripe");
  assert.equal(workMode(first), "");
  assert.equal(jobType(first), "");
});

test("Ashby keeps relevant secondary locations, structured country and employment information", () => {
  assert.equal(second.city, "Gurgaon");
  assert.equal(workMode(second), "Remote");
  assert.equal(jobType(second), "Internship");
  const remote = normalize("certa", { ...ash, location: "Remote", secondaryLocations: [],
    address: { postalAddress: { addressCountry: "IN" } } });
  assert.equal(remote.city, "Remote, India");
  assert.equal(normalize("certa", { ...ash, secondaryLocations: [] }), null);
  assert.equal(normalize("certa", { ...ash, isListed: false }), null);
});

test("unknown boards, unsafe URLs, malformed IDs and unrelated work are excluded", () => {
  for (const patch of [
    { absolute_url: "javascript:alert(1)" }, { absolute_url: "https://user@example.invalid" },
    { absolute_url: "http://example.invalid" }, { id: "invalid" }, { title: "Data collector" },
    { title: "Technical recruiter" }, { location: { name: "Indiana" } }, { title: {} },
  ]) assert.equal(normalize("stripe", { ...gh, ...patch }), null);
  assert.equal(normalize("unknown", gh), null);
  assert.equal(normalize("certa", { ...ash, id: "123" }), null);
});

test("upstream errors and malformed payloads are distinct from a valid empty board", async () => {
  await assert.rejects(readSource("stripe", async () => new Response("", { status: 503 })));
  await assert.rejects(readSource("stripe", async () => Response.json({ jobs: null })));
  await assert.rejects(readSource("stripe", async () => Response.json({ jobs: [null, {}] })));
  assert.deepEqual(await readSource("stripe", async () => Response.json({ jobs: [] })), { jobs: [] });
});

test("catalog readback survives database reopen and summary omits posting details", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rolefold-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "boards.sqlite");
  let db = initialize(new DatabaseSync(file));
  const cold = catalog(loadBoards(db), true, now);
  assert.equal(cold.responded, 0);
  assert.equal(needsRefresh(cold, now), true);
  const written = catalog(await refreshBoards(db, now, listing(first, first, second)), true, now);
  db.close();
  db = initialize(new DatabaseSync(file));
  const saved = catalog(loadBoards(db), false, now);
  db.close();
  const { jobs, ...summary } = saved;
  assert.deepEqual(written, summary);
  assert.equal(saved.active, 2);
  assert.equal(saved.responded, 100);
  assert.equal(jobs.length, 2);
  assert.ok(jobs.every((j) => !isNew(j, now)));
  assert.ok(saved.sources.every((s) => s.checked === now && s.success === now));
});

test("outage hides only that board, preserves the baseline and permits a one-minute retry", async (t) => {
  const db = database(t);
  const read = listing(first, second);
  await refreshBoards(db, now, read);
  const failure = await refreshBoards(db, now + hour, async (board) => {
    if (board === "stripe") throw Error("timeout");
    return read(board);
  });
  const report = catalog(failure, false, now + hour);
  assert.equal(report.responded, 99);
  assert.deepEqual(report.jobs.map((job) => job.id), [second.id]);
  const bad = report.sources.find((s) => s.board === "stripe");
  assert.equal(bad.count, 0);
  assert.equal(bad.removed, 0);
  assert.equal(bad.success, now);
  assert.equal(bad.state, "unavailable");
  const calls = [];
  const recover = (id) => { calls.push(id); return read(id); };
  await refreshBoards(db, now + hour + minute - 1, recover);
  assert.deepEqual(calls, []);
  const rows = await refreshBoards(db, now + hour + minute, recover);
  assert.deepEqual(calls, ["stripe"]);
  const row = rows.find((s) => s.board === "stripe");
  assert.equal(row.added, 0);
  assert.equal(row.jobs[0].firstSeen, now);
  assert.equal(row.state, "ok");
});

test("new and closed roles are counted only after a successful baseline", async (t) => {
  const db = database(t);
  await refreshBoards(db, now, listing(first));
  const replacement = normalize("stripe", { ...gh, id: 456 });
  const rows = await refreshBoards(db, now + hour, listing(replacement));
  const row = rows.find((item) => item.board === "stripe");
  assert.equal(row.added, 1);
  assert.equal(row.removed, 1);
  assert.equal(isNew(row.jobs[0], now + 2 * hour), true);
  assert.equal(isNew(row.jobs[0], now + 49 * hour), false);
  const old = catalog(rows, false, now + 38 * hour);
  assert.equal(old.active, 0);
  assert.equal(old.sources[0].state, "stale");
  assert.equal(needsRefresh(old, now + 38 * hour), true);
});

test("concurrent scans are shared and successful boards are cached for ten minutes", async (t) => {
  const db = database(t);
  let active = 0, peak = 0, calls = 0;
  const read = async () => {
    calls++;
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return { jobs: [] };
  };
  const [a, b] = await Promise.all([refreshBoards(db, now, read), refreshBoards(db, now, read)]);
  assert.deepEqual(a, b);
  assert.ok(peak <= 4);
  assert.equal(calls, 100);
  await refreshBoards(db, now + 10 * minute - 1, read);
  assert.equal(calls, 100);
  assert.equal(needsRefresh(catalog(a, true, now), now + minute), false);
  await refreshBoards(db, now + 10 * minute, read);
  assert.equal(calls, 200);
});

test("keyword, location alias, employer, work mode and saved filters can be combined", () => {
  const jobs = [first, second];
  assert.deepEqual(filterJobs(jobs, {}), [second, first]);
  assert.deepEqual(filterJobs(jobs, { query: "PYTHON Bangalore" }), [first]);
  assert.deepEqual(filterJobs(jobs, { query: "Gurugram", mode: "Remote", board: "certa",
    savedOnly: true }, [second.id]), [second]);
  assert.deepEqual(filterJobs(jobs, { board: "stripe", mode: "Remote" }), []);
  assert.deepEqual(filterJobs(jobs, { savedOnly: true }, ["removed-id"]), []);
  assert.deepEqual(jobs, [first, second]);
});

test("API refuses unmarked, cross-site or arbitrary board requests before storage or network access", async () => {
  const url = "http://localhost/api/discovery";
  for (const headers of [{}, { "X-Rolefold-Refresh": "1", "sec-fetch-site": "cross-site" },
    { "X-Rolefold-Refresh": "1", origin: "https://example.invalid" }]) {
    const result = await POST(new Request(url, { method: "POST", headers }));
    assert.equal(result.status, 403);
  }
  assert.equal((await GET(new Request(url + "?board=test"))).status, 400);
});

test("browser requests only public listings, sends no profile or search terms, and checks counts", async () => {
  const fake = async (url, options) => {
    assert.equal(url, "/api/discovery");
    assert.equal(options.method, "POST");
    assert.deepEqual(options.headers, { "X-Rolefold-Refresh": "1" });
    assert.equal(options.body, undefined);
    return Response.json({ sources: [], jobs: [], active: 0 });
  };
  assert.equal((await fetchCatalog(true, undefined, fake)).active, 0);
  await assert.rejects(fetchCatalog(false, undefined, async () =>
    Response.json({ sources: [], jobs: [], active: 1 })), /Incomplete/);
});

test("discovery respects country data, explicit India exclusions and valid secondary locations", () => {
  for (const name of ["Remote excluding India", "Delhi, Ontario", "Hyderabad, Pakistan", "Outside India"])
    assert.equal(normalize("stripe", { ...gh, location: { name } }), null, name);
  const foreign = { ...ash, location: "Delhi", address: { postalAddress: { addressCountry: "CA" } } };
  assert.equal(normalize("certa", { ...foreign, secondaryLocations: [] }), null);
  assert.equal(normalize("certa", foreign).city, "Gurgaon");
});

test("an open tab hides expired listings and updates board counts even without a profile", () => {
  const data = { active: 1, responded: 1, sources: [{state:"ok", success:now, count:1}],
    jobs: [{ ...first, checked: now }] };
  assert.equal(currentCatalog(data, now + 36 * hour).active, 1);
  const stale = currentCatalog(data, now + 36 * hour + 1);
  assert.equal(stale.responded, 0);
  assert.equal(stale.sources[0].state, "stale");
  assert.equal(stale.active, 0);
  assert.equal(data.active, 1);
});

test("a malformed feed cannot close every job or reset its first-seen date", async (t) => {
  const db = database(t);
  const initial = listing(first);
  await refreshBoards(db, now, initial);
  const broken = async (board) => board === "stripe"
    ? readSource(board, async () => Response.json({ jobs: [{ title: "Software Engineer" }] }))
    : initial(board);
  const [row] = await refreshBoards(db, now + hour, broken);
  assert.equal(row.state, "unavailable");
  assert.equal(row.removed, 0);
  assert.equal(row.success, now);
  const [recovered] = await refreshBoards(db, now + hour + minute, initial);
  assert.equal(recovered.jobs[0].firstSeen, now);
  assert.equal(recovered.added, 0);
  const foreign = await readSource("stripe", async () => Response.json({
    jobs: [{ ...gh, location: { name: "Toronto, Canada" } }],
  }));
  assert.deepEqual(foreign.jobs, []);
});

test("a partial response missing a listing identifier cannot retire that listing", async () => {
  await assert.rejects(readSource("stripe", async () =>
    Response.json({ jobs: [gh, { ...gh, id: undefined }] })), /Invalid job/);
  await assert.rejects(readSource("certa", async () =>
    Response.json({ jobs: [{ ...ash, jobUrl: undefined }] })), /Invalid job/);
});
