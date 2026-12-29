import { employers } from "../../boards.mjs";
import { readSource, validId } from "../../sources.mjs";

export const dynamic = "force-dynamic";

// Only public board identifiers leave the browser. Always check the provider,
// independent of the cached discovery feed.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const board = params.get("board"), id = params.get("id");
  const reply = (body, status) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!Object.hasOwn(employers, board) || !id || !validId(board, id)) return reply({}, 400);
  try {
    const { jobs } = await readSource(board);
    const job = jobs.find((row) => String(row.remoteId) === id);
    return job ? reply(job, 200) : reply({}, 404);
  } catch {
    return reply({}, 503);
  }
}
