// Server-only helpers. The local desktop app is bound to loopback. Refuse
// cleartext connections elsewhere, and never accept an account ID from a client.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash, timingSafeEqual } from "node:crypto";

export const reply = (value, status = 200) => Response.json(value, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export function account(request, keys) {
  const url = new URL(request.url);
  const host = request.headers.get("host") || url.host;
  const origin = url.protocol + "//" + host;
  if (url.protocol !== "https:" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return null;
  if (request.headers.get("sec-fetch-site") !== "same-origin" ||
      (request.method !== "GET" && request.headers.get("origin") !== origin)) return null;
  const supplied = request.headers.get("authorization")?.match(/^Bearer ([\w-]{32,128})$/)?.[1];
  if (!supplied) return null;
  const hash = (value) => createHash("sha256").update(value).digest();
  const candidate = hash(supplied);
  const allowed = new Set((keys || "").split(",").map((s) => s.trim()).filter((s) => /^[\w-]{32,128}$/.test(s)));
  for (const key of allowed) if (timingSafeEqual(hash(key), candidate)) return candidate.toString("hex");
  return null;
}

let db;
export function privateDb() {
  if (!db) {
    const dir = join(process.cwd(), ".rolefold");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    db = new DatabaseSync(join(dir, "private.sqlite"));
    db.exec("PRAGMA busy_timeout=3000");
  }
  return db;
}
