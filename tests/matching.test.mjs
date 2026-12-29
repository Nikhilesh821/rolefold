import { test } from "node:test";
import assert from "node:assert/strict";
import { blank, extract } from "../app/engine.mjs";
import { filterJobs } from "../app/discovery.mjs";
import { gate, match, prepareJob, profileIndex, rank, screen, splitJobs } from "../app/matching.mjs";

const now = Date.now();
const p = { ...blank, ...extract("Demo Graduate\nBuilt Python APIs with SQL and JavaScript.\nLearning Rust"),
  year: "2027", exp: "0", gpa: "7.5" };
const job = (description, patch) => prepareJob({
  id: "demo-1", title: "Software Engineer", company: "Example", city: "Bengaluru",
  checked: now, description, ...patch,
});
const structured = job("Minimum qualifications\nClass of 2027\nFreshers welcome\nMinimum CGPA of 7.5/10");

test("explicit requirements pass at the thresholds, missing numbers never count as zero", () => {
  assert.equal(gate(p, structured).pass, true);
  for (const key of ["year", "exp", "gpa", "verified"]) {
    const result = gate({ ...p, [key]: "" }, structured, undefined, true);
    assert.equal(result.pass, false);
    assert.equal(result.missing.length, 1);
  }
  for (const patch of [{ year: "2026" }, { gpa: "7.49" }])
    assert.equal(gate({ ...p, ...patch }, structured).fail.length, 1);
});

test("preferred qualifications, alternatives and four-point grades are not hard requirements", () => {
  const info = splitJobs("2026 or 2027 graduates\nMinimum 7.5 CGPA\nRequired skills: React and SQL\nPreferred qualifications:\n3+ years of experience\nPython");
  assert.equal(info.years, "2026, 2027");
  assert.equal(info.gpa, "7.5");
  assert.equal(info.exp, "");
  assert.equal(info.must, "React, SQL");
  assert.match(info.preferred, /Python/);
  assert.equal(splitJobs("Must have: Python or Java").must, "");
  assert.equal(splitJobs("2 years of experience preferred").exp, "");
  assert.equal(splitJobs("CGPA 3.5/4").gpa, "");
});

test("100% coverage cannot override a mandatory experience threshold", () => {
  const role = job("2–5 years of software engineering experience\nRequired skills: Python, SQL");
  const [result] = screen([role], p, new Set([role]));
  assert.equal(result.coverage.score, 100);
  assert.equal(result.status, "excluded");
  assert.equal(result.checks.canConfirm, false);
  assert.match(result.checks.fail[0], /2\+/);
});

test("only supported résumé lines count, never a URL, email, negation or learning goal", () => {
  const text = p.verified + "\nNo Docker experience\nhttps://example.invalid/Kotlin\nredis@example.invalid";
  const profile = extract(text);
  const result = match(profileIndex(profile), job("Java, JavaScript, SQL, Python, Rust, Docker, Kotlin, Redis"));
  assert.equal(result.count, 3);
  assert.equal(result.score, 38);
  assert.deepEqual(result.evidence.filter((r) => r.line).map((r) => r.key), ["JavaScript", "Python", "SQL"]);
  assert.equal(profile.skills, "JavaScript, Python, SQL");
  assert.equal(match(profileIndex(profile), structured).score, null);
});

test("confirmed skills resolve mandatory gaps without adding résumé evidence", () => {
  const role = job("Mandatory skills: Python, Kotlin");
  assert.deepEqual(gate(p, role, undefined, true).missing, ["Kotlin skill evidence"]);
  const [result] = screen([role], { ...p, skills: "Kotlin" }, new Set([role]));
  assert.equal(result.status, "eligible");
  assert.equal(result.coverage.score, 50);
});

test("uncertain conditions require review, including an empty description", () => {
  const role = job("Bachelor degree and work authorization required.");
  assert.deepEqual(role.flags, ["work authorization", "education"]);
  assert.equal(gate(p, job("")).pass, false);
  assert.equal(gate(p, role).pass, false);
  const decisions = new Set([role]);
  assert.equal(screen([role], p, decisions)[0].status, "eligible");
  assert.equal(screen([job("New requirements")], p, decisions)[0].status, "review");
  assert.equal(screen([role], p, new Set())[0].status, "review");
});

test("unavailable, expired and closed postings stay excluded after review", () => {
  for (const patch of [{ closed: true }, { unavailable: true }, { checked: 0 },
    { checked: now - 37 * 3600000 }]) {
    assert.equal(gate(p, { ...structured, ...patch }, undefined, true, now).pass, false);
  }
});

test("preference order uses city aliases and strict mode distinguishes missing work mode", () => {
  const prefs = { ...p, cities: "Gurgaon, Bangalore", strict: true, roles: "Engineer, Developer" };
  assert.equal(rank(prefs, structured), 1);
  assert.equal(rank(prefs, { city: "Gurugram" }), 0);
  assert.equal(gate(prefs, { ...structured, city: "Pune" }).fail.length, 1);
  assert.equal(gate({ ...prefs, roles: "Analyst" }, structured).fail.length, 1);
  assert.equal(gate({ ...p, mode: "Remote" }, structured).review.length, 1);
  assert.equal(gate({ ...p, mode: "Remote" }, { ...structured, mode: "Hybrid" }).fail.length, 1);
});

test("salary preferences request the correct manual check for internships and full-time jobs", () => {
  const prefs = { ...p, stipend: "12000", fixed: "6", pay: "8", unlisted: false };
  assert.equal(gate(prefs, structured).review.length, 2);
  const internship = job("Freshers eligible", { title: "Software Engineer Intern" });
  assert.match(gate(prefs, internship).review.join(), /stipend/);
  assert.equal(gate({ ...prefs, unlisted: true }, internship).pass, true);
});

test("screening, bookmarks and matching sort compose, browsing works without a profile", () => {
  const jobs = [structured, job("Python", { id: "demo-2" }), job("SQL, React", { id: "demo-3" }),
    job("3 years of experience", { id: "demo-4" })];
  assert.equal(screen(jobs, null, new Set()), jobs);
  const rows = screen(jobs, p, new Set());
  assert.deepEqual(rows.map((r) => r.status), ["eligible", "review", "review", "excluded"]);
  const filters = { status: "review", sort: "best", query: "Bangalore" };
  assert.deepEqual(filterJobs(rows, filters).map((r) => r.id), ["demo-2", "demo-3"]);
  assert.equal(filterJobs(rows, { ...filters, savedOnly: true }, ["demo-3"]).length, 1);
});

test("multiple thresholds cannot silently qualify someone on the first one alone", () => {
  for (const description of [
    "0 years of experience\n4 years of experience",
    "Freshers welcome\nCGPA 7/10\nMinimum CGPA 9/10",
    "Class of 2027\nClass of 2028",
  ]) assert.equal(gate(p, job(description)).pass, false);
});

test("negative statements and learning goals never satisfy an AWS gate, including legacy imports", () => {
  const role = job("Required skills: AWS");
  for (const line of [
    "AWS: no hands-on experience", "AWS is not a skill I have",
    "I am learning Python and AWS", "Studying AWS next semester",
    "Team used AWS, but I never did.", "I want to learn AWS.",
  ]) {
    const candidate = { ...blank, ...extract("Sample Developer\n" + line) };
    assert.equal(candidate.skills, "", line);
    assert.equal(match(profileIndex(candidate), role).score, 0, line);
    assert.equal(gate({ ...candidate, skills: "AWS" }, role, undefined, true).pass, false, line);
  }
  const pos = extract("Sample Developer\nBuilt an AWS service. No Azure experience.");
  assert.equal(match(profileIndex(pos), role).score, 100);
});

test("distinguishes Go from ordinary prose and preserves machine learning evidence", () => {
  assert.equal(extract("I helped the launch go smoothly.").skills, "");
  assert.equal(extract("Skills: Go, Python").skills, "Python, Go");
  assert.equal(extract("Built with Go").skills, "Go");
  assert.match(extract("Trained a machine learning model using Python.").skills, /Machine learning/);
});

test("keeps mandatory clauses independent from preferred skills and unrelated alternatives", () => {
  const role = job("5+ years of experience required, Java preferred.");
  assert.equal(role.exp, "5");
  assert.equal(role.must, "");
  assert.equal(gate(p, role, undefined, true).pass, false);
  assert.equal(splitJobs("12+ years of professional experience in software or infrastructure engineering").exp, "12");
  assert.equal(splitJobs("A degree or 3 years of experience").exp, "");
  assert.equal(splitJobs("Preferred qualifications:\nProficiency in Ruby\nRequired skills:\nPython\nSQL").must, "Python, SQL");
  assert.equal(splitJobs("Proficiency in SQL (advanced), Python and git (intermediate)&nbsp;").must, "SQL, Python, Git");
});

test("alternatives count once and cannot hide an independent mandatory skill", () => {
  const role = job("Required skills: Java or Python, SQL is mandatory.");
  assert.equal(role.must, "SQL");
  assert.deepEqual(role.alternatives, [["Java", "Python"]]);
  assert.equal(match(profileIndex(p), role).score, 100);
  const only = (text) => gate({ ...blank, verified: text }, role, undefined, true);
  assert.deepEqual(only("Java").missing, ["SQL skill evidence"]);
  assert.deepEqual(only("SQL").missing, ["Java or Python skill evidence"]);
  assert.equal(only("Python, SQL").pass, true);
  assert.equal(match(profileIndex({ verified: "Java, Python" }), role).score, 50);
  assert.equal(splitJobs("Required skills: CI/CD, SQL").must, "CI/CD, SQL");
});

test("automatically checks only fully understood structured skill lists", () => {
  assert.equal(gate(p, job("Freshers welcome\nRequired skills: Python or Java")).pass, true);
  assert.equal(gate(p, job("Freshers welcome\nRequired skills: Rust or Go")).pass, false);
  for (const skills of ["Python or Java, SQL", "Python or another language", "Java and Python or SQL"])
    assert.equal(gate(p, job("Freshers welcome\nRequired skills: " + skills)).pass, false);
});

test("strict locations use whole cities, retain aliases and allow multiple locations", () => {
  const prefs = { ...p, strict: true, cities: "Noida, Gurgaon, Mumbai" };
  for (const city of ["Greater Noida, India", "Navi Mumbai, India", "Noida Extension"])
    assert.equal(gate(prefs, { ...structured, city }).pass, false, city);
  assert.equal(rank(prefs, { city: "Noida (Hybrid), India" }), 0);
  assert.equal(rank(prefs, { city: "Pune / Gurugram, India" }), 1);
});

test("a separate preference cannot cancel a mandatory experience threshold", () => {
  for (const [d, minimum] of [
    ["5+ years of experience required and Java preferred", "5"],
    ["At least 4 years of experience required (Python preferred)", "4"],
    ["3 years of experience required. python preferred.", "3"],
    ["3-5 years of experience (MBA preferred)", "3"],
  ]) {
    const role = job(d);
    assert.equal(role.exp, minimum, d);
    assert.equal(gate(p, role, undefined, true).pass, false, d);
  }
  for (const d of ["3 years of experience preferred", "5 years of experience (preferred)",
    "Java and 3 years of experience preferred", "Up to 4 years of experience"]) {
    assert.equal(job(d).exp, "", d);
  }
});

test("an ambiguous graduation year range stays in review instead of rejecting the second year", () => {
  for (const d of ["Class of 2026-2027", "Batch of 2026 – 2028", "Graduating in 2026 to 2027",
    "2026–2027 graduates"]) {
    const role = job(d);
    const result = gate(p, role);
    assert.equal(result.pass, false);
    assert.equal(result.fail.length, 0, d);
    assert.equal(result.canConfirm, true);
  }
  assert.equal(job("Class of 2026 or 2027").years, "2026, 2027");
  assert.equal(gate(p, job("Class of 2026")).fail.length, 1);
});

test("recognized experience wording in employer listings cannot be waived by review", () => {
  const examples = [
    ["7+ years of backend experience, including 2 years as a lead", "7"],
    ["Experience: 3+ years in customer delivery", "3"],
    ["10 and above years in presales", "10"],
    ["5+ years of technical program management with 3+ years in data operations", "5"],
    ["Three+ years of experience in research", "3"],
    ["Five to seven years of hands-on experience designing products", "5"],
    ["6+ years in software testing", "6"],
    ["Have 3–6&nbsp;years shipping software as an engineer", "3"],
    ["Industry experience of 2+ years in technical work", "2"],
  ];
  for (const [description, expected] of examples) {
    const role = job(description);
    assert.equal(role.exp, expected, description);
    assert.equal(gate(p, role, undefined, true).pass, false);
    assert.equal(gate({ ...p, exp: expected }, role).pass, false);
  }
});

test("company age, alternatives, optional and maximum years stay outside the minimum", () => {
  for (const description of [
    "Our firm has 20 years in business.",
    "We have 10 years of backend experience as a team.",
    "Our company has 8 years of industry experience.",
    "Preferred qualifications\nThree+ years of backend experience",
    "Experience: up to 4 years",
    "3+ years of backend experience or an equivalent degree",
    "MBA or 5 years of software experience",
    "Experience: 3 years preferred",
  ]) assert.equal(job(description).exp, "", description);
});
