import test from "node:test";
import assert from "node:assert/strict";
import { blank, extract, replaceResume, tags } from "../app/engine.mjs";
import { readFile } from "../app/files.mjs";

test("a fresh profile contains no contact details or resume", () => {
  for (const key of ["name", "email", "phone", "base", "verified"]) {
    assert.equal(blank[key], "");
  }
});

test("resume text is preserved alongside extracted details", () => {
  const text = "Demo Student | demo@example.invalid\nB.Tech\nCGPA: 8.5\nC++, Python, SQL";
  const profile = extract(text);
  assert.equal(profile.name, "Demo Student");
  assert.equal(profile.email, "demo@example.invalid");
  assert.equal(profile.degree, "B.Tech");
  assert.equal(profile.gpa, "8.5");
  assert.equal(profile.verified, text);
  assert.equal(profile.base, text);
  assert.equal(profile.phone, "");
});

test("skill suggestions distinguish Java and JavaScript", () => {
  assert.deepEqual(tags("JavaScript, C++, JavaScript"), ["JavaScript", "C++"]);
});

test("file reader rejects oversized documents before reading them", async () => {
  await assert.rejects(readFile({ name: "sample.pdf", size: 5 * 1024 ** 2 + 1 }), /5 MB/);
});

test("file reader rejects unsupported types", async () => {
  await assert.rejects(readFile({ name: "sample.exe", size: 5 }), /PDF or DOCX/);
});

test("a new or unidentified résumé never inherits an earlier candidate's data", () => {
  const previous = { ...blank, ...extract("First Student\nfirst@example.invalid\nSQL"),
    year: "2025", exp: "3", cities: "Pune", start: "2026-02-02", file: {}, school: "Old college" };
  for (const text of ["Other Student\nother@example.invalid\nPython", "First Student\nPython",
    "Other Student\nfirst@example.invalid\nPython", "First Student\nother@example.invalid\nPython"]) {
    const next = replaceResume(previous, text);
    assert.equal(next.base, text);
    assert.equal(next.skills, "Python");
    assert.equal(next.file, undefined);
    assert.equal(next.school, undefined);
    for (const field of ["year", "exp", "cities", "start"]) assert.equal(next[field], "");
  }
  const file = { name: "updated.pdf" };
  const same = replaceResume(previous, "First Student\nFIRST@example.invalid\nPython", file);
  assert.equal(same.year, "2025");
  assert.equal(same.file, file);
  assert.equal(same.skills, "Python");
});

test("four-point and percentage grades are never imported as grades out of ten", () => {
  for (const line of ["CGPA: 3.9/4", "CPI 3.6 out of 4.0", "CGPA: 9%", "CGPA: 8/12"]) {
    assert.equal(extract(line).gpa, "", line);
  }
  assert.equal(extract("CGPA: 8.30 / 10").gpa, "8.30");
  assert.equal(extract("CPI 10/10").gpa, "10");
});
