import test from "node:test";
import assert from "node:assert/strict";
import { blank, extract, tags } from "../app/engine.mjs";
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
