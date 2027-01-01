import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { catalog, catalogSummary, history, initialize, catalogResponse, refreshRun } from "../../catalog.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let database;
function db() {
  if (!database) {
    const directory = join(process.cwd(), ".rolefold");
    mkdirSync(directory, { recursive: true });
    database = initialize(new DatabaseSync(join(directory, "listings.sqlite")));
  }
  return database;
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

async function discover(request, refresh) {
  const url = new URL(request.url);
  if ([...url.searchParams.keys()].some((key) => key !== "summary"))
    return json({ error: "Only the summary option is supported." }, 400);
  if (refresh) {
    const site = request.headers.get("sec-fetch-site");
    const origin = request.headers.get("origin");
    const host = request.headers.get("host") || url.host;
    if (request.headers.get("X-Rolefold-Refresh") !== "1" ||
        (site && site !== "same-origin") ||
        (origin && origin !== url.protocol + "//" + host)) {
      return json({ error: "Use Refresh jobs in Rolefold." }, 403);
    }
    // Next can wrap even a zero-byte POST in a ReadableStream.
    // Read only the first chunk, without buffering an unexpected payload.
    if (request.body) {
      const reader = request.body.getReader();
      try {
        if (!(await reader.read()).done) {
          void reader.cancel().catch(() => {});
          return json({ error: "Send an empty refresh request." }, 400);
        }
      } catch {
        return json({ error: "Invalid refresh request." }, 400);
      } finally {
        reader.releaseLock();
      }
    }
  }
  try {
    const summary = url.searchParams.get("summary") === "1";
    if (!refresh) {
      if (!summary) return catalogResponse(db());
      const data = catalogSummary(db());
      return json({ ...data, history: history(db()) });
    }
    const run = await refreshRun(db());
    return json({ ...catalog(run.rows, summary), refresh: run.refresh, history: history(db()) });
  } catch {
    return json({ error: "Could not load job listings." }, 503);
  }
}

export const GET = (request) => discover(request, false);
export const POST = (request) => discover(request, true);
