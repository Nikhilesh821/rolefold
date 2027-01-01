import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { packBackup, unpackBackup, serverCopy } from "../app/backup.mjs";
import { deriveKey, randomSalt, seal, unseal } from "../app/vault.mjs";
import { handleBackup } from "../app/api/backup/server.mjs";
import { liveForm, dispatch } from "../app/api/submission/server.mjs";
import { approvedBody, deliveryInfo, mapFields, outcome, target, transmit } from "../app/delivery.mjs";
import { history, initialize, refreshRun } from "../app/catalog.mjs";
import { checkGoogle, readGmail } from "../app/mail-input.mjs";

const origin = "http://127.0.0.1:3000";
const owner = "a".repeat(40), other = "b".repeat(40);
const env = { ROLEFOLD_DIRECT_TOKEN: owner, ROLEFOLD_GH_STRIPE: "mock" };
function database(t) {
  const db = initialize(new DatabaseSync(":memory:"));
  t.after(() => db.close());
  return () => db;
}
async function request(path, init, headers = {}) {
  const r = new Request(origin + path, init);
  r.headers.set("sec-fetch-site", "same-origin");
  r.headers.set("origin", origin);
  if (init.body) r.headers.set("content-length", String((await r.clone().arrayBuffer()).byteLength));
  for (const [key, value] of Object.entries(headers)) r.headers.set(key, value);
  return r;
}
const field = (name, label, type = "input_text") => ({ label, required: true, fields: [{ name, type }] });
const raw = { title: "Software Engineer", id: 42, content: "Freshers welcome",
  location: { name: "Pune" }, absolute_url: "https://example.invalid/jobs/42",
  questions: [field("first_name", "First"), field("last_name", "Last"), field("email", "Email"),
    field("resume", "Resume", "input_file"), field("question_2", "Favourite project", "textarea")] };
const read = (patch = {}) => liveForm("stripe", "42", async () => Response.json({ ...raw, ...patch }));
async function packet() {
  const job = await read();
  const values = ["Demo", "Candidate", "demo@example.invalid", "", "Inventory"];
  return { job: { ...job, form: job.questions }, date: Date.now(), attempt: crypto.randomUUID(),
    blob: new Blob(["%PDF-test"]), filename: "resume.pdf", timeline: [],
    formSnapshot: values.map((value) => ({ value })) };
}
function transport(t, send, options = {}) {
  const db = database(t);
  return async (url, init) => dispatch(await request(url, init, options.headers), options.env || env,
    { send, read: () => read(options.patch), database: db });
}

test("delivery is opt-in and requires a same-origin owner, token and configured employer", async (t) => {
  const p = await packet();
  for (const options of [{ env: {} }, { env: { ROLEFOLD_DIRECT_TOKEN: owner } },
    { headers: { "sec-fetch-site": "cross-site" } }, { headers: { authorization: "Bearer " + other } }]) {
    await assert.rejects(deliveryInfo(p.job, owner, "", transport(t, assert.fail, options)));
  }
  assert.throws(() => target({ board: "amazon", remoteId: "5" }));
  assert.throws(() => target({ board: "stripe", remoteId: "../jobs" }));
});

test("unhandled questions, sensitive disclosures, hidden fields and changed IDs require handoff", async () => {
  for (const patch of [{ id: 500 }, { data_compliance: [{ requires_consent: true }] },
    { location_questions: [field("city", "City")] }, { questions: [] },
    { questions: [...raw.questions, field("question_6", "Visa sponsorship")] },
    { questions: [...raw.questions, field("question_7", "Extra", "input_hidden")] },
    { questions: [...raw.questions, field("unknown", "Other")] }])
    await assert.rejects(read(patch));
});

test("one of two concurrent approvals claims a persistent receipt and transfers exactly the reviewed fields", async (t) => {
  const p = await packet();
  let calls = 0, received;
  const api = transport(t, async (url, init) => {
    calls++;
    received = { url, fields: [...init.body.keys()], resume: await init.body.get("resume").text(),
      answer: init.body.get("question_2"), redirect: init.redirect };
    return Response.json({ application_id: 555 });
  });
  assert.deepEqual(await deliveryInfo(p.job, owner, "", api), p.job.form);
  const states = await Promise.all([p, p].map(async (a) => transmit(a.job, await approvedBody(a), owner, api)));
  assert.deepEqual(states.sort(), ["confirmed", "pending"]);
  assert.equal(calls, 1);
  assert.deepEqual(received, { url: "https://boards-api.greenhouse.io/v1/boards/stripe/jobs/42",
    fields: ["first_name", "last_name", "email", "question_2", "resume"], resume: "%PDF-test",
    answer: "Inventory", redirect: "error" });
  assert.equal((await deliveryInfo(p.job, owner, p.attempt, api)).state, "confirmed");
  assert.equal((await deliveryInfo(p.job, owner, crypto.randomUUID(), api)).state, "pending");
  await assert.rejects(deliveryInfo(p.job, owner, "", api), /previous/);
});

test("changed form, edited file, stale approval and cross-origin POST never send", async (t) => {
  const p = await packet();
  let sends = 0;
  for (const options of [{ patch: { title: "Data Engineer" } }, { patch: { questions: raw.questions.slice(0, 4) } },
    { edited: true }, { old: true }, { headers: { origin: "https://example.invalid" } }]) {
    const api = transport(t, () => { sends++; }, options);
    const body = await approvedBody({ ...p, date: options.old ? Date.now() - 180000 : p.date });
    if (options.edited) body.set("file", new Blob(["%PDF-other"]), "resume.pdf");
    assert.notEqual(await transmit(p.job, body, owner, api), "confirmed");
  }
  assert.equal(sends, 0);
  assert.throws(() => mapFields(p.job.form, ["", "Test", "a@example.invalid", "", "Answer"]));
});

test("ambiguous receipts and timeouts remain pending and are never retried", async (t) => {
  const p = await packet();
  for (const send of [() => Response.json({}), () => Response.json({ success: false, application_id: 4 }),
    () => { throw Error("timeout"); }, () => new Response("", { status: 503 })]) {
    let calls = 0;
    const api = transport(t, () => { calls++; return send(); });
    for (let n = 0; n < 2; n++)
      assert.equal(await transmit(p.job, await approvedBody(p), owner, api), "pending");
    assert.equal(calls, 1);
    assert.equal(outcome(p, "pending").applied, undefined);
  }
  assert.equal(outcome(p, "confirmed", 25).applied, 25);
  assert.equal(outcome(p, "blocked").status, "Submission failed");
});

test("portable backup preserves attachments and rejects damage, incorrect aliases and invalid files", async () => {
  const salt = randomSalt();
  const active = { name: "vault:demo", salt, key: await deriveKey("a long test phrase", salt) };
  const record = { revision: 4, saved: ["role"], p: { verified: "Synthetic Candidate", file: new File(["abc"], "resume.docx") },
    apps: [{ blob: new Blob(["example packet"]) }] };
  const file = packBackup(await seal(record, active));
  const bytes = await file.arrayBuffer();
  assert.ok(!Buffer.from(bytes).includes("Synthetic Candidate"));
  const item = await unseal(unpackBackup(bytes), active);
  assert.equal(await item.p.file.text(), "abc");
  assert.equal(await item.apps[0].blob.text(), "example packet");
  assert.deepEqual(item.saved, ["role"]);
  await assert.rejects(unseal(unpackBackup(bytes), { ...active, name: "vault:other" }));
  new Uint8Array(bytes)[44] ^= 1;
  await assert.rejects(unseal(unpackBackup(bytes), active));
  assert.throws(() => unpackBackup(new ArrayBuffer(5)));
});

test("server copies are isolated by key, size checked and protected against stale overwrites", async (t) => {
  const db = database(t);
  const api = async (url, init) => handleBackup(await request(url, init), owner + "," + other, db);
  const salt = randomSalt();
  const file = (revision, value = salt) => packBackup({ revision, salt: value, version: 1,
    iv: new Uint8Array(12), data: new Uint8Array(32) });
  await serverCopy(owner, file(3), api);
  await serverCopy(owner, file(3), api);
  await assert.rejects(serverCopy(other, null, api), /No backup/);
  await assert.rejects(serverCopy(owner, file(2), api), /newer/);
  await assert.rejects(serverCopy(owner, file(4, randomSalt()), api), /different/);
  await serverCopy(owner, file(4), api);
  await serverCopy(other, file(1, randomSalt()), api);
  assert.equal(unpackBackup(await (await serverCopy(owner, null, api)).arrayBuffer()).revision, 4);
  await assert.rejects(serverCopy("x".repeat(40), null, api));
  await assert.rejects(serverCopy(owner, new Blob(["invalid"]), api));
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM vault_backups").get().n, 2);
});

test("refresh history persists actual failures, retries and cached commands with a 30-run limit", async (t) => {
  const db = database(t)(), now = Date.now();
  const readBoard = async (name) => {
    if (name === "stripe") throw Error("offline");
    return { jobs: [] };
  };
  await Promise.all(Array.from({ length: 20 }, () => refreshRun(db, now, readBoard, "daily")));
  await refreshRun(db, now + 500, readBoard);
  assert.equal(history(db).length, 1);
  assert.equal(history(db)[0].failed, 1);
  await refreshRun(db, now + 60000, async () => ({ jobs: [] }), "retry");
  assert.equal(history(db)[0].attempted, 1);
  for (let i = 0; i < 32; i++) await refreshRun(db, now + 61000 + i, readBoard, "command");
  assert.equal(history(db).length, 30);
  assert.equal(history(db)[0].attempted, 0);
});

test("Gmail connection check reads the inbox label only and scans honor the selected time window", async () => {
  const signal = new AbortController().signal;
  let calls = 0;
  await checkGoogle("mock", signal, async (url) => {
    calls++;
    assert.ok(url.endsWith("/labels/INBOX?fields=id"));
    return Response.json({ id: "INBOX" });
  });
  assert.equal(calls, 1);
  for (const days of [7, 30, 90]) {
    await readGmail("mock", [{ job: { company: "Example" } }], signal, async (url) => {
      assert.ok(new URL(url).searchParams.get("q").startsWith("newer_than:" + days + "d "));
      return Response.json({ resultSizeEstimate: 0 });
    }, days);
  }
});

test("configured imports refresh all four employers without extending review time or accepting redirects", async () => {
  const { readReviewedFeed } = await import("../app/sources.mjs");
  const now = Date.now();
  const url = "https://example.invalid/jobs.json";
  const batch = (link) => ({ reviewedAt: new Date(now).toISOString(),
    rows: [{ title: "Software Engineer", link, summary: "Java", city: "Pune, India" }] });
  for (const [board, link] of [
    ["microsoft", "https://apply.careers.microsoft.com/careers/job/1234567890"],
    ["accenture", "https://www.accenture.com/in-en/careers/jobdetails?id=EXAMPLE_12345"],
    ["cognizant", "https://careers.cognizant.com/global-en/jobs/123456789/software-developer/"],
    ["meta", "https://www.metacareers.com/jobs/123456789"],
  ]) {
    const fixture = async (u, opts) => {
      assert.equal(u, url);
      assert.equal(opts.redirect, "error");
      assert.equal(opts.credentials, "omit");
      return Response.json(batch(link));
    };
    const { jobs } = await readReviewedFeed(board, url, fixture, now + 100);
    assert.equal(jobs[0].reviewed, now);
    assert.equal(jobs[0].summary, true);
    await assert.rejects(readReviewedFeed(board, url, fixture, now + 37 * 3600000));
    await assert.rejects(readReviewedFeed(board, url, async () => Response.json(batch(url))));
  }
  await assert.rejects(readReviewedFeed("meta", "http://example.invalid", assert.fail));
  await assert.rejects(readReviewedFeed("meta", url, async () => new Response("x".repeat(200001))));
});

test("summary polling detects both server and scheduled writes and recomputes expiration without writes", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { catalogSummary, catalog, loadBoards } = await import("../app/catalog.mjs");
  const dir = mkdtempSync(join(tmpdir(), "rolefold-poll-"));
  const path = join(dir, "catalog.sqlite");
  const db = initialize(new DatabaseSync(path)), worker = initialize(new DatabaseSync(path));
  t.after(() => { db.close(); worker.close(); rmSync(dir, { recursive: true }); });
  const now = Date.now();
  assert.equal(catalogSummary(db, now).active, 0);
  const equalAt = (time) => assert.deepEqual(catalogSummary(db, time), catalog(loadBoards(db), true, time));
  await refreshRun(db, now, async (board) => ({ jobs: board === "stripe" ?
    [{ board, id: "stripe-1", description: "example" }] : [] }));
  equalAt(now);
  await refreshRun(worker, now + 700000, async (board) => ({ jobs: board === "meta" ?
    [{ board, id: "meta-one", reviewed: now }, { board, id: "meta-two", reviewed: now }] : [] }));
  equalAt(now + 700000);
  assert.equal(catalogSummary(db, now + 700000).active, 2);
  equalAt(now + 36 * 3600000 + 1);
  assert.equal(catalogSummary(db, now + 36 * 3600000 + 1).active, 0);
});

test("catalog responses preserve fresh history, board expiry, independent bodies and database isolation", async t => {
  const { catalogResponse, loadBoards, catalog } = await import("../app/catalog.mjs");
  const db = database(t)(), empty = database(t)(), now = Date.now();
  const get = async time => {
    const response = catalogResponse(db, time);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), JSON.parse(JSON.stringify({
      ...catalog(loadBoards(db), false, time), history: history(db),
    })));
  };
  await get(now);
  await refreshRun(db, now, async board => ({jobs:board === "stripe" ? [{board,id:"1"}] : []}));
  await Promise.all([get(now),get(now)]);
  assert.equal((await catalogResponse(empty, now).json()).active, 0);
  await get(now + 36*3600000 + 1);
  await get(now);
  db.exec("DELETE FROM refresh_history");
  await get(now);
});
