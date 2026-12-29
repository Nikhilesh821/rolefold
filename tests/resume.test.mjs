import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { blank, extract } from "../app/engine.mjs";
import { prepareJob, profileIndex, gate } from "../app/matching.mjs";
import { additionsFor, compare, defaults, recommend } from "../app/resume.mjs";
import { makeDoc } from "../app/resume-file.mjs";

const source = [
  "Sample Candidate", "person@example.invalid", "Skills", "HTML, SQL, Python",
  "Projects", "First Project", "- Built a portfolio using HTML.",
  "Second Project", "- Wrote tests.", "- Utilized Python in order to process 120 records.",
  "Education", "B.Tech 2027",
].join("\n");
const person = { ...blank, ...extract(source) };
const posting = (description) => prepareJob({ description, title: "Engineer", checked: Date.now() });
const job = posting("Required skills: Java or Python, SQL is mandatory.\nPreferred skills:\nDocker");
const both = { original: { blob: true }, tailored: { blob: true } };

test("orders complete projects and their own bullets, preserving contacts, dates and facts", () => {
  const result = compare(Object.freeze(person), job);
  const text = result.tailored.text;
  assert.equal(result.original.text, source);
  assert.equal(person.verified, source);
  assert.match(text, /Skills\nSQL, Python, HTML/);
  assert.match(text, /Second Project\n- Used Python to process 120 records.\n- Wrote tests.\nFirst Project\n- Built a portfolio using HTML./);
  assert.ok(text.endsWith("Education\nB.Tech 2027"));
  assert.ok(text.includes(person.email));
  assert.deepEqual(result.tailored.issues, []);
  assert.equal(compare(person, job, { ...defaults, order: false, concise: false }).tailored.text, source);
});

test("keeps uncertain project boundaries and unmarked continuation lines in place", () => {
  const text = source.replace("120 records.", "120 records.\nfor a service.");
  const result = compare(extract(text), job, { ...defaults, concise: false });
  assert.ok(result.tailored.text.includes(text.slice(text.indexOf("Projects"))));
});

test("uses one criterion per alternative group and neither inflates scores nor breaks ties", () => {
  const c = compare(person, job);
  assert.equal(c.original.score, 67);
  assert.equal(c.tailored.score, 67);
  assert.equal(c.original.count, 2);
  assert.ok(c.tailored.evidence.find((e) => e.key === "Java or Python").line);
  assert.deepEqual(c.tailored.evidence.filter((e) => !e.line).map((e) => e.key), ["Docker"]);
  assert.equal(recommend(c, both), "Original");
  assert.equal(recommend(c, { tailored: both.tailored }), "Tailored");
  assert.equal(recommend(c, {}), null);
});

test("requires an explicit opt-in for confirmed skills absent from the résumé", () => {
  const p = { ...person, skills: "Docker, Java, Excel" };
  assert.deepEqual(additionsFor(p, job).sort(), ["Docker", "Java"]);
  assert.equal(compare(p, job).tailored.score, 67);
  const c = compare(p, job, { ...defaults, additions: ["Docker", "Docker", "Excel", "Ruby"] });
  assert.equal(c.tailored.score, 100);
  assert.deepEqual(c.tailored.issues, []);
  assert.doesNotMatch(c.tailored.text, /Excel|Ruby|Java/);
  assert.equal(c.tailored.text.match(/Docker/g).length, 1);
  assert.equal(recommend(c, both), "Tailored");
  assert.equal(recommend(c, { original: both.original, tailored: { error: "unreadable" } }), "Original");
  assert.equal(compare(person, job).tailored.score, 67);
});

test("denied, planned and team-only experience never becomes a new claim", () => {
  const aws = posting("Required skills: AWS");
  for (const line of ["AWS: no hands-on experience", "I would like to learn AWS", "Team used AWS.",
    "Learning goals:\nAWS", "No experience with:\n- AWS", "I have yet to use AWS."]) {
    const p = { ...person, ...extract(source + "\n" + line), skills: "AWS" };
    assert.deepEqual(additionsFor(p, aws), [], line);
    const c = compare(p, aws, { ...defaults, additions: ["AWS"] });
    assert.equal(c.original.score, 0, line);
    assert.equal(c.tailored.score, 0, line);
    assert.equal(c.tailored.text.match(/AWS/g).length, 1, line);
    assert.equal(gate(p, aws, profileIndex(p), true).pass, false, line);
  }
});

test("a verb, a URL or an email never unlocks an automatic skill addition", () => {
  const p = { ...person, verified: source + "\nI helped a release go smoothly.\nhttps://example.invalid/Docker\naws@example.invalid",
    skills: "Go, Docker, AWS" };
  const target = posting("Required skills: Go, Docker, AWS");
  assert.equal(compare(p, target).tailored.score, 0);
  assert.deepEqual(additionsFor(p, target), []);
});

test("targeted drafting doesn't read a skill disavowed in the benchmark as a new confirmation", () => {
  const p = { ...person, base: source + "\nNo Docker experience.", skills: "Docker" };
  assert.deepEqual(additionsFor(p, job), []);
  const c = compare(p, job, { ...defaults, additions: ["Docker"] });
  assert.equal(c.tailored.score, 67);
  assert.equal(c.original.text, p.base);
});

test("handles missing criteria, unreadable text and missing verified email", () => {
  const p = { ...person, verified: source.replace(person.email, "�") };
  const c = compare(p, posting("Freshers welcome"));
  assert.equal(c.original.score, null);
  assert.equal(c.tailored.score, null);
  assert.equal(c.tailored.issues.length, 2);
  assert.equal(c.original.issues.length, 0);
});

test("DOCX contains escaped document text and no external relationships", async () => {
  const blob = await makeDoc(source + "\n- Built A & B <example>.");
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const xml = await zip.file("word/document.xml").async("string");
  assert.match(xml, /A &amp; B &lt;example&gt;/);
  assert.doesNotMatch(xml, /<example>/);
  assert.doesNotMatch(await zip.file("_rels/.rels").async("string"), /TargetMode="External"/);
});

test("blank separators remain between full project groups", () => {
  const text = source.replace("First Project", "\nFirst Project").replace("Second Project", "\nSecond Project");
  const result = compare(extract(text), job);
  assert.match(result.tailored.text, /Projects\n\nSecond Project\n.*120 records.\n- Wrote tests.\n\nFirst Project/);
});

test("missing profile email can be explicitly included without replacing an existing address", () => {
  const p = { ...person, verified: source.replace(person.email + "\n", "") };
  const opt = { ...defaults, includeEmail: true };
  assert.ok(compare(p, job).tailored.issues.length);
  const c = compare(p, job, opt);
  assert.deepEqual(c.tailored.issues, []);
  assert.ok(c.tailored.text.includes(person.email));
  const other = { ...person, verified: source.replace(person.email, "other@example.invalid") };
  assert.ok(compare(other, job, opt).tailored.issues.length);
  assert.ok(!compare(other, job, opt).tailored.text.includes(person.email));
});
