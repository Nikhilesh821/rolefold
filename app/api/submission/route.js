import { dispatch } from "./server.mjs";
import { reply } from "../../private-server.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handle(request) {
  try { return await dispatch(request); }
  catch { return reply({ state: "pending" }, 503); }
}
export const GET = handle;
export const POST = handle;
