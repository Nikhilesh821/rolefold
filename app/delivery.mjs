import { employers, provider } from "./boards.mjs";
export const validTarget = (board, id) =>
  Object.hasOwn(employers, board) &&
  provider(board) === "Greenhouse" &&
  /^[1-9]\d{0,15}$/.test(String(id));
const name = (q) => q.id.replace(/^q\d+-/, "").replace(/\[\]$/, "");
const required = ["first_name", "last_name", "email", "resume"];
// Never dispatch when any disclosure, consent, manual field, or unsupported
// attachment would be omitted. Standard contact fields and job questions only.
export function supported(qs) {
  if (!Array.isArray(qs) || !qs.length || qs.length > 80) return false;
  const names = new Set();
  for (const q of qs) {
    if (typeof q?.id !== "string") return false;
    const key = name(q);
    if (names.has(key) || !/^q\d+-/.test(q.id)) return false;
    names.add(key);
    if (key === "resume") {
      if (q.kind !== "resume") return false;
      continue;
    }
    if (!/^(first_name|last_name|email|phone|question_\d+)$/.test(key))
      return false;
    if (!["text", "long", "select", "multi"].includes(q.kind)) return false;
    if (!key.startsWith("question_") && q.kind !== "text") return false;
    if (
      ["multi", "select"].includes(q.kind) &&
      (!q.opts?.length ||
        new Set(q.opts.map((o) => o.label)).size !== q.opts.length ||
        q.opts.some((o) => !o.value))
    )
      return false;
  }
  return required.every((k) => names.has(k));
}
export function mapFields(qs, values) {
  if (!supported(qs) || !Array.isArray(values) || values.length !== qs.length)
    throw Error("This form requires an employer-site review.");
  const form = new FormData();
  for (const [i, q] of qs.entries()) {
    const key = name(q);
    if (key === "resume") continue;
    const v = values[i] === "" && q.kind === "multi" ? [] : values[i];
    if (
      q.kind === "multi"
        ? !Array.isArray(v) || new Set(v).size !== v.length
        : typeof v !== "string"
    )
      throw Error("Check the answer format.");
    const entries = [v].flat();
    if (
      !entries.length ||
      entries.every((x) => typeof x === "string" && !x.trim())
    ) {
      if (q.required || required.includes(key))
        throw Error("Complete " + q.label + " first.");
      continue;
    }
    for (const text of entries) {
      if (
        typeof text !== "string" ||
        !text.trim() ||
        text.length > 12000 ||
        text.includes("\0")
      )
        throw Error("Check the answer length.");
      if (required.includes(key) && text.length > 255)
        throw Error("Shorten the contact information.");
      if (key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text))
        throw Error("Check your email.");
      if (
        /^(first_name|last_name|phone)$/.test(key) &&
        /https?:|www\./i.test(text)
      )
        throw Error("Remove links from contact details.");
      if (q.kind === "multi" || q.kind === "select") {
        const option = q.opts.find((o) => o.label === text);
        if (!option) throw Error("Review the employer’s choices.");
        form.append(key + (q.kind === "multi" ? "[]" : ""), option.value);
      } else form.append(key, text);
    }
  }
  return form;
}
export async function digest(input) {
  const data =
    typeof input === "string" ? new TextEncoder().encode(input) : input;
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export const snapshot = (j, form) =>
  JSON.stringify([
    j.title,
    j.link,
    j.city,
    j.updated,
    j.description,
    form,
  ]);
export const seal = async (meta, blob) =>
  digest(JSON.stringify([meta, await digest(await blob.arrayBuffer())]));
export function target(j) {
  if (!validTarget(j.board, j.remoteId))
    throw Error("Unsupported destination.");
  return (
    "/api/submission?" +
    new URLSearchParams({ board: j.board, id: String(j.remoteId) })
  );
}
export async function approvedBody(packet) {
  const values = packet.formSnapshot.map((q) => q.value);
  mapFields(packet.job.form, values);
  const meta = {
    attempt: packet.attempt,
    at: packet.date,
    board: packet.job.board,
    id: String(packet.job.remoteId),
    posting: await digest(snapshot(packet.job, packet.job.form)),
    values,
    filename: packet.filename,
  };
  const body = new FormData();
  body.append("approval", JSON.stringify(meta));
  body.append("seal", await seal(meta, packet.blob));
  body.append("file", packet.blob, packet.filename);
  return body;
}
export async function transmit(job, body, token, request = fetch) {
  try {
    const r = await request(target(job), {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "X-Rolefold-Action": "approved-once" },
      body,
      signal: AbortSignal.timeout(40000),
      redirect: "error",
      cache: "no-store",
    });
    const result = await r.json();
    if (r.ok && ["confirmed", "blocked", "failed"].includes(result.state))
      return result.state;
  } catch {}
  return "pending";
}
export function outcome(packet, state, date = Date.now()) {
  const result =
    state === "confirmed"
      ? "Applied"
      : state === "blocked" || state === "failed"
        ? "Submission failed"
        : "Confirmation pending";

  const detail =
    state === "confirmed"
      ? "Greenhouse confirmed receipt."
      : state === "blocked"
        ? "Preflight failed. No file was sent to the employer. Review the posting again."
        : state === "failed"
          ? "Greenhouse rejected the request. No retry was made."
          : "Receipt not verified. Check the employer or email before taking further action.";
  return {
    ...packet,
    status: result,
    delivery: state,
    applied: state === "confirmed" ? date : undefined,
    confirmation: state === "confirmed" ? "Greenhouse receipt" : "",
    timeline: [...packet.timeline, { status: result, date, detail }],
  };
}

export async function deliveryInfo(job, token, attempt = "", request = fetch) {
  if (!/^[\w-]{32,128}$/.test(token)) throw Error("Enter your Rolefold delivery access token.");
  const res = await request(target(job) + (attempt ? "&attempt=" + encodeURIComponent(attempt) : ""), {
    headers: { Authorization: "Bearer " + token }, cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(16000),
  });
  if (!res.ok) throw Error("Check delivery access or use the employer website.");
  const info = await res.json();
  if (attempt) return info;
  if (info.state === "previous") throw Error("A previous attempt exists. Check its outcome before applying again.");
  if (info.state !== "available" || !supported(info.questions))
    throw Error("Direct submission unavailable for this form. Use the manual packet.");
  if (info.posting !== await digest(snapshot(job, info.questions)))
    throw Error("The posting changed. Refresh Jobs and review it again.");
  return info.questions;
}
