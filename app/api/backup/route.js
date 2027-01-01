import { handleBackup } from "./server.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = (request) => handleBackup(request);
export const POST = (request) => handleBackup(request);
