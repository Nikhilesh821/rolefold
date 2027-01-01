import {
  mapFields,
  digest,
  seal,
  snapshot,
  validTarget,
  supported,
} from "../../delivery.mjs";
import { account, privateDb, reply } from "../../private-server.mjs";
import { formSchema, simpleForm } from "./schema.mjs";
import { clean, normalize } from "../../sources.mjs";

export async function liveForm(board, id, request = fetch) {
  if (!validTarget(board, id)) throw Error("Unsupported employer.");
  const response = await request("https://boards-api.greenhouse.io/v1/boards/" + board +
    "/jobs/" + id + "?questions=true", { cache: "no-store", redirect: "error",
    credentials: "omit", signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error("Posting unavailable.");
  const raw = await response.json();
  const job = normalize(board, raw);
  if (!job || String(raw.id) !== id || !simpleForm(raw)) throw Error("Employer review required.");
  const questions = formSchema(raw, clean);
  if (!supported(questions)) throw Error("Employer review required.");
  return { ...job, questions };
}

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function ledger(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS dispatch_receipts (
    scope TEXT PRIMARY KEY, attempt TEXT NOT NULL UNIQUE, state TEXT NOT NULL, created INTEGER NOT NULL
  )`);
  return {
    get: (scope) => db.prepare("SELECT attempt,state,created FROM dispatch_receipts WHERE scope=?").get(scope),
    claim: (scope, attempt) => db.prepare(
      "INSERT OR IGNORE INTO dispatch_receipts VALUES(?,?,'pending',?)",
    ).run(scope, attempt, Date.now()).changes === 1,
    finish: (scope, attempt, state) => db.prepare(
      "UPDATE dispatch_receipts SET state=? WHERE scope=? AND attempt=? AND state='pending'",
    ).run(state, scope, attempt),
  };
}

export async function dispatch(req, env = process.env, { read = liveForm, send = fetch, database = privateDb } = {}) {
  const u = new URL(req.url), board = u.searchParams.get("board"), id = u.searchParams.get("id");
  const disabled = () => reply({ state: "blocked" });
  if (env.ROLEFOLD_DIRECT_TOKEN?.includes(",") || !account(req, env.ROLEFOLD_DIRECT_TOKEN)) return reply({ state: "blocked" }, 403);
  if (!validTarget(board, id) || u.searchParams.getAll("board").length !== 1 ||
      u.searchParams.getAll("id").length !== 1) return disabled();
  const store = ledger(database());
  // One owner per standalone installation. Rotating the access token must
  // never erase an attempt or enable a second transmission.
  const scope = board + ":" + id;
  const key = env["ROLEFOLD_GH_" + board.toUpperCase()]?.trim();
  if (req.method === "GET") {
    const prior = store.get(scope);
    if (u.searchParams.has("attempt")) {
      return prior && prior.attempt === u.searchParams.get("attempt")
        ? reply({ state: prior.state, date: prior.created }) : reply({ state: "pending" });
    }
    if (!key || prior) return reply({ state: prior ? "previous" : "blocked" });
    try {
      const job = await read(board, id);
      return reply({ state: "available", questions: job.questions,
        posting: await digest(snapshot(job, job.questions)) });
    } catch { return disabled(); }
  }
  if (req.method !== "POST" || req.headers.get("X-Rolefold-Action") !== "approved-once")
    return reply({ state: "blocked" }, 403);
  if (!key || req.signal.aborted || u.searchParams.has("attempt")) return disabled();
  if (await store.get(scope)) return reply({ state: "pending" });
  const size = Number(req.headers.get("content-length"));
  if (
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > 6 * 1024 * 1024 ||
    !req.headers.get("content-type")?.startsWith("multipart/form-data;")
  )
    return disabled();
  let form, meta;
  try {
    const data = await req.formData();
    if ([...data.keys()].length !== 3) return disabled();
    meta = JSON.parse(data.get("approval"));
    const file = data.get("file");
    if (
      typeof meta.attempt !== "string" || !uuid.test(meta.attempt) ||
      meta.board !== board ||
      meta.id !== id ||
      !Number.isSafeInteger(meta.at) ||
      Math.abs(Date.now() - meta.at) > 120000 ||
      !(file instanceof Blob) ||
      !file.size ||
      file.size > 5 * 1024 * 1024 ||
      file.name !== meta.filename ||
      !["resume.pdf", "resume.docx"].includes(meta.filename)
    )
      return disabled();
    const bytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    const signature = String.fromCharCode(...bytes);
    if (
      /\.pdf$/i.test(meta.filename)
        ? signature !== "%PDF-"
        : !signature.startsWith("PK\u0003\u0004")
    )
      return disabled();
    if ((await seal(meta, file)) !== data.get("seal")) return disabled();
    const live = await read(board, id);
    if (
      live.closed ||
      !supported(live.questions) ||
      meta.posting !== (await digest(snapshot(live, live.questions)))
    )
      return disabled();
    form = mapFields(live.questions, meta.values);
    form.append("resume", file, meta.filename);
  } catch {
    return disabled();
  }
  // The live job check can take time. Recheck consent before reserving a receipt.
  const expired = () => req.signal.aborted || Math.abs(Date.now() - meta.at) > 120000;
  if (expired()) return disabled();
  if (!(await store.claim(scope, meta.attempt)))
    return reply({ state: "pending" });
  if (expired()) {
    await store.finish(scope, meta.attempt, "failed");
    return reply({ state: "failed" });
  }
  // Reserve before calling the provider. An interrupted request must never be retried.
  let state = "pending";
  try {
    const r = await send(
      "https://boards-api.greenhouse.io/v1/boards/" + board + "/jobs/" + id,
      {
        method: "POST",
        headers: {
          Authorization: "Basic " + btoa(key + ":"),
          Accept: "application/json",
        },
        body: form,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      },
    );
    if ([400, 401, 403, 404, 422].includes(r.status)) state = "failed";
    else if (r.ok) {
      const data = await r.json();
      const receipt =
        (Number.isSafeInteger(data?.application_id) &&
          data.application_id > 0) ||
        (typeof data?.application_id === "string" &&
          /^[1-9]\d{0,18}$/.test(data.application_id));
      if (
        !data.error &&
        !data.errors &&
        data.success !== false &&
        (receipt ||
          (typeof data.message === "string" &&
            /^(?:your application has been submitted(?: successfully)?|application submitted successfully)[.!]?$/i.test(
              data.message || "",
            )))
      )
        state = "confirmed";
    }
  } catch {}
  if (state !== "pending") await store.finish(scope, meta.attempt, state);
  return reply({ state });
}
