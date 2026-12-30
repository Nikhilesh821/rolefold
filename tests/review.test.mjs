import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { blank, extract } from "../app/engine.mjs";
import { gate, prepareJob, payLabels } from "../app/matching.mjs";
import { readImport, readSource } from "../app/sources.mjs";
import { isCurrent, untrackedJobs } from "../app/discovery.mjs";
import { catalog } from "../app/catalog.mjs";
import { recheck } from "../app/handoff.mjs";
import { POST } from "../app/api/discovery/route.js";

const profile = { ...blank, verified: "Python developer", gpa: 8, exp: 1, pay: 10, fixed: 8,
  stipend: 15000, start: "2027-09-01", unlisted: true };
const job = (description) => prepareJob({ title: "Software Developer", checked: Date.now(), description });
const check = (description) => gate(profile, job(description), undefined, true);

test("review cannot bypass a second mandatory experience or CGPA threshold", () => {
  for (const text of ["1 year of experience\n5 years of experience", "CGPA 8/10\nMinimum CGPA 9/10"])
    assert.equal(check(text).pass, false);
  assert.equal(check("1 year of experience\nPreferred qualifications\n5 years of experience").pass, true);
});

test("allowing missing pay does not waive disclosed package, fixed or stipend minimums", () => {
  for (const text of ["CTC: 5 LPA", "CTC: ₹6–9 LPA", "Fixed pay: INR 7.5 LPA", "Stipend: ₹12,000/month"])
    assert.equal(check(text).pass, false, text);
  const terms = job("CTC: 9 to 12 LPA\nFixed: 8 LPA");
  assert.deepEqual(payLabels(terms.terms), ["CTC ₹9–12 LPA", "Fixed ₹8 LPA"]);
  assert.ok(gate(profile, terms).review.some((v) => v.includes("CTC")));
  assert.equal(check("CTC: 10 LPA\nFixed salary: 8 LPA").pass, true);
  assert.equal(check("CTC: 6 LPA\nCTC: 12 LPA").canConfirm, true);
});

test("explicit start dates require availability evidence and block late candidates", () => {
  assert.equal(check("Start date: 2027-07-01").pass, false);
  assert.equal(check("Must join by 2027-09-01").pass, true);
  assert.equal(gate(blank, job("Start date: 2027-09-01")).missing.includes("Available from"), true);
});

test("goals and denials spanning lines cannot become confirmed skills", () => {
  for (const line of ["I have 0 years of AWS experience", "No knowledge of:\nAWS",
    "Interested in:\nAWS", "I am inexperienced with AWS", "AWS: zero practical experience"]) {
    assert.equal(extract(line + "\nSkills\nPython").skills, "Python", line);
  }
  assert.equal(extract("1.0 years of AWS experience").skills, "AWS");
});

test("tracked IDs, changed IDs reusing the same link, and duplicate jobs stay out of discovery", () => {
  const seen = { id: "one", link: "https://example.invalid/1" };
  const fresh = { id: "two", link: "https://example.invalid/2" };
  assert.deepEqual(untrackedJobs([seen, { ...seen, id: "x" }, { ...seen, link: "new" }, fresh, fresh], [seen]), [fresh]);
});

test("re-reading a reviewed import never renews the verification time", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rolefold-import-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const now = Date.now(), expires = now + 36 * 3600000 + 1;
  const rows = [{ title: "Software Engineer", city: "Pune, India", summary: "Freshers welcome",
    link: "https://www.accenture.com/in-en/careers/jobdetails?id=ATCI-12345" }];
  writeFileSync(join(directory, "accenture.json"), JSON.stringify({ reviewedAt: new Date(now).toISOString(), rows }));
  const { jobs } = await readImport("accenture", directory, now);
  const entry = { ...jobs[0], checked: now + 1000 };
  assert.equal(isCurrent(entry, expires), false);
  assert.equal(catalog([{ board: "accenture", jobs, state: "ok", success: now + 1000 }], false, expires).active, 0);
  await assert.rejects(readImport("accenture", directory, expires));
  await assert.rejects(readImport("stripe", directory, now));
  await assert.rejects(readImport("accenture", directory, now - 1));
  await assert.rejects(recheck(entry, async () => Response.json({ ...entry, reviewed: now + 1 })));
  assert.equal(prepareJob(entry).needsCheck, true);
});

test("partner boards reject malformed identities and honor explicit foreign countries", async () => {
  const row = { text: "Software Engineer", hostedUrl: "https://jobs.lever.co/cred/1",
    categories: { location: "Pune", allLocations: ["Bengaluru"] }, country: "US" };
  await assert.rejects(readSource("cred", async () => Response.json([row])));
  row.id = "8b535f0b-1c68-4982-95b0-91f9edb5945e";
  assert.deepEqual(await readSource("cred", async () => Response.json([row])), { jobs: [] });
});

test("refresh rejects unexpected request bodies before any source reads", async () => {
  const res = await POST(new Request("http://localhost/api/discovery", {
    method: "POST", body: "unexpected", headers: { "X-Rolefold-Refresh": "1" },
  }));
  assert.equal(res.status, 400);
});

test("an unrelated four-point scale does not cancel a separate ten-point minimum", () => {
  assert.equal(check("CGPA 9/10\nAcademic scale 3/4").pass, false);
});
