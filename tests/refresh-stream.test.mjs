// A production Next.js POST may carry a stream even with Content-Length 0.
// Exercise the full route against a new SQLite file in an isolated test process.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { POST } from "../app/api/discovery/route.js";

test("cold start accepts an empty stream and persists the first available board", async (t) => {
  const original = process.cwd();
  const directory = mkdtempSync(join(tmpdir(), "rolefold-stream-"));
  t.after(() => {
    process.chdir(original);
    rmSync(directory, { recursive: true, force: true });
  });
  process.chdir(directory);
  t.mock.method(globalThis, "fetch", async (url) => {
    if (!url.includes("/boards/stripe/")) throw Error("Offline fixture");
    return Response.json({ jobs: [{ id: 42, title: "Software Engineer",
      absolute_url: "https://example.invalid/job/42", location: { name: "Pune" } }] });
  });
  const res = await POST(new Request("http://localhost/api/discovery", {
    method: "POST", headers: { "X-Rolefold-Refresh": "1", "Content-Length": "0" },
    body: new ReadableStream({ start(controller) { controller.close(); } }), duplex: "half",
  }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.responded, 1);
  assert.equal(data.jobs[0].id, "stripe-42");
});
