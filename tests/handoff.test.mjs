import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { blank, extract } from "../app/engine.mjs";
import { prepareJob } from "../app/matching.mjs";
import { compare } from "../app/resume.mjs";
import { changeOutcome, insertApplication, makePacket, prepareApplication, recheck } from "../app/handoff.mjs";

const profile = { ...blank, ...extract("Test User\ntest@example.invalid\nBuilt Python applications and SQL reports."), exp: "0" };
const raw = { board: "stripe", remoteId: 1, id: "stripe-1", title: "Engineer", company: "Example",
  link: "https://example.invalid/job", checked: Date.now(), description: "Freshers welcome" };
const job = prepareJob(raw);
const comparison = compare(profile, job);
const file = { text: profile.verified, blob: new Blob(["fixture"]) };
const input = { profile, job, comparison, file, approved: true, choice: "Tailored",
  answers: { "Full name": profile.name, Email: profile.email } };
const packet = prepareApplication(input);

test("approval binds checked text, answers and current eligibility", () => {
  for (const patch of [{ approved: false }, { answers: {} }, { file: { ...file, text: "modified" } },
    { job: { ...job, closed: true } }, { job: { ...job, exp: "3" } }])
    assert.throws(() => prepareApplication({ ...input, ...patch }));
});
test("rechecking uses only the job ID and provider and detects changes", async () => {
  await recheck(job, async (url) => {
    assert.equal(url, "/api/posting?board=stripe&id=1");
    return Response.json(raw);
  });
  await assert.rejects(recheck(job, async () => Response.json({ ...raw, title: "Changed" })), /changed/);
  await assert.rejects(recheck(job, async () => new Response(null, { status: 404 })), /unavailable/);
});
test("duplicate posting IDs and links do not create a second packet", () => {
  assert.throws(() => insertApplication([packet], packet));
  assert.throws(() => insertApplication([packet], { job: { ...job, id: "other" } }));
});
test("pending or failed attempts require explicit confirmation before counting", () => {
  const pending = changeOutcome(packet, "Confirmation pending");
  assert.ok(!pending.applied);
  assert.throws(() => changeOutcome(pending, "Applied"));
  const applied = changeOutcome(pending, "Applied", { attested: true });
  assert.equal(changeOutcome(applied, "Interview").applied, applied.applied);
  assert.throws(() => changeOutcome(applied, "Prepared"));
});
test("ZIP preserves approved bytes and answers without changing submission status", async () => {
  const zip = await JSZip.loadAsync(await (await makePacket(packet)).arrayBuffer());
  assert.equal(await zip.file("resume.docx").async("string"), "fixture");
  assert.match(await zip.file("answers.txt").async("string"), /test@example.invalid/);
  assert.equal(packet.status, "Prepared");
});

test("a summary requires a separate check of the original employer posting", () => {
  const summary = { ...job, summary: true, needsCheck: true, checks: { confirmed: true } };
  assert.throws(() => prepareApplication({ ...input, job: summary }), /Verify the original/);
  const result = prepareApplication({ ...input, job: summary, verifiedPosting: true });
  assert.equal(result.verifiedPosting, true);
  assert.equal(result.status, "Prepared");
});

test("the posting recheck refuses mismatched source identity, closures and publication changes", async () => {
  for (const patch of [{ board: "other" }, { remoteId: 42 }, { closed: true }, { unavailable: true },
    { updated: "2027-01-01" }, { published: "2027-01-01" }])
    await assert.rejects(recheck(job, async () => Response.json({ ...raw, ...patch })));
});
