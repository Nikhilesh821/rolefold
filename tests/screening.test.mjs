import test from "node:test";
import assert from "node:assert/strict";
import { blank } from "../app/engine.mjs";
import { filterJobs } from "../app/discovery.mjs";
import { prepareJob, gate, screen } from "../app/matching.mjs";
import { normalize } from "../app/sources.mjs";

const p = { ...blank, verified: "Skills: Python, SQL", exp: "0", year: "2027", gpa: "8" };
const job = (description, title = "Software Engineer", patch = {}) =>
  prepareJob({ title, description, checked: Date.now(), ...patch });

test("mandatory industry experience survives a separate preference, ranges and employer wording", () => {
  for (const [description, years] of [
    ["3+ years of non-internship professional software development experience", "3"],
    ["5+ years of experience, preferably in fintech", "5"],
    ["Minimum experience of at least 14 Years", "14"],
    ["Experience: 5–8+ years in Linux systems engineering", "5"],
    ["2+ years of technical support experience", "2"],
    ["5+ years of hands-on industry ML experience", "5"],
    ["3 years of experience. 5 years of experience.", "5"],
    ["Experience: 1.5 years", "1.5"],
    ["6 plus years of experience", "6"],
    ["5+ years of proven experience", "5"],
    ["3+ years of overall software engineering experience", "3"],
  ]) {
    const role = job(description);
    assert.equal(role.exp, years, description);
    assert.equal(gate(p, role, undefined, true).pass, false);
  }
});

test("company history, alternatives and optional experience remain unresolved", () => {
  for (const description of [
    "Preferred qualifications\n3+ years of non-internship professional software development experience",
    "Ideally 5+ years of experience", "Experience: 2–4 years preferred",
    "Our firm has 6 years of technical support experience",
    "Bachelor's degree or 3 years of ML experience", "Experience: 0–1 years or 3 years of experience",
  ]) {
    const role = job(description);
    assert.equal(role.exp, "", description);
    assert.equal(gate(p, role).pass, false);
  }
});

test("structured fresher ranges check both ends, required skills, grades and graduation", () => {
  for (const text of ["Experience: 0–1 years", "0 to 1 years of experience", "Experience: 0-1 yrs"]) {
    const role = job(text + "\nClass of 2027\nRequired skills: Python and SQL\nMinimum CGPA: 8/10");
    assert.equal(gate(p, role).pass, true, text);
    assert.equal(gate({ ...p, exp: "1" }, role).pass, true);
    for (const patch of [{ exp: "" }, { exp: "2" }, { year: "2026" }, { gpa: "7" }, { verified: "SQL" }])
      assert.equal(gate({ ...p, ...patch }, role, undefined, true).pass, false);
  }
  for (const text of ["Experience: 0–1 years\nWork authorization required", "Experience: 0–1 years\nMust know Perl",
    "Experience: 2-0 years", "Experience: 0–1 years\nExperience: 0-2 years"])
    assert.equal(gate(p, job(text)).pass, false);
  assert.equal(gate(p, job("Experience: 0–1 years", "Engineer", { summary: true })).pass, false);
});

test("titles cannot silently contradict a structured description", () => {
  const conflict = job("Freshers welcome", "Backend Developer (3+ years of experience)");
  assert.equal(gate(p, conflict, undefined, true).pass, false);
  assert.equal(gate(p, job("Class of 2027", "Developer - 2026 graduates"), undefined, true).pass, false);
  assert.equal(gate(p, job("Freshers welcome", "Senior Software Engineer")).pass, false);
  assert.equal(gate(p, job("Freshers welcome", "Developer - 2026 graduates"), undefined, true).pass, false);
});

test("mixed stipend and full-time terms cannot hide pay conflicts", () => {
  const role = job("Stipend: ₹25,000/month\nCTC: 6 LPA", "Full-time Developer");
  assert.equal(gate({ ...p, pay: 10 }, role, undefined, true).pass, false);
});

test("early-career sorting prioritizes explicit evidence without granting eligibility", () => {
  const rows = screen([
    job("Python", "Backend Engineer", { id: "1" }),
    job("Check the original", "Software Engineer Intern", { id: "2", summary: true }),
    job("0-2 years of professional software engineering experience", "Developer", { id: "3" }),
    job("3 years of experience", "Graduate Engineer", { id: "4" }),
  ], p, new Set());
  assert.deepEqual(filterJobs(rows, { sort: "entry", status: "review" }).map((r) => r.id), ["3", "2", "1"]);
  assert.equal(rows[3].status, "excluded");
  assert.equal(rows[3].entryHint, "");
  assert.ok(rows.every((r) => !r.checks.pass));
});

test("encoded HTML spacing preserves minimum experience and skill boundaries", () => {
  const row = normalize("stripe", { id: 17, title: "Backend Engineer", location: { name: "Pune" },
    absolute_url: "https://example.invalid/jobs/17",
    content: "&lt;p&gt;3+&amp;nbsp;years of experience&lt;/p&gt;&lt;p&gt;Required skills: SQL&lt;/p&gt;" });
  assert.equal(prepareJob(row).exp, "3");
  assert.equal(prepareJob(row).must, "SQL");
});
