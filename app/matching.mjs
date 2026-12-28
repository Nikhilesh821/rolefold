import { has, list, norm, supports, tags } from "./engine.mjs";
import { jobType, workMode } from "./discovery.mjs";

export function splitJobs(input) {
  const pieces = input.split(/\n|;|(?<=[.!?])\s+(?=[A-Z])/);
  const required = [];
  let optional = false;
  for (const piece of pieces) {
    const line = piece.trim().replace(/^[•*-]\s*/, "");
    if (
      /^(?:preferred qualifications|bonus points|good to have|nice to have|preferred skills)\s*:?$/i.test(
        line,
      )
    )
      optional = true;
    if (
      /^(?:requirements|minimum qualifications|what you need|must have|required skills|eligibility)\s*:?$/i.test(
        line,
      )
    )
      optional = false;
    if (
      !optional &&
      !/\b(preferred|preferably|bonus|optional|nice to have|good to have|a plus|up to|at most|maximum|not required|not mandatory|not necessary|or equivalent)\b/i.test(
        line,
      )
    )
      required.push(line);
  }
  const text = required.join("\n");
  const experience = text.match(
    /(?<![\d.])(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:(?:to|[-–—])\s*\d+\s*)?(?:years?|yrs?)\b(?:\s+of)?\s+(?:(?:relevant|professional|industry|work|hands[- ]on|full[- ]time|software|engineering|development|prior|programming|commercial|related|practical) ){0,5}experience/i,
  );
  const batch = text.match(
    /(?:\b(?:batch|class) of\s+|\bgraduating in\s+)(20\d\d(?:\s*(?:,|\/|and|or|&)\s*20\d\d)*)\b|\b(20\d\d(?:\s*(?:,|\/|and|or|&)\s*20\d\d)*)\s+(?:graduates?|batch(?:es)?)\b/i,
  );
  const gpa = text.match(
    /\b(?:cgpa|cpi)\s*(?:of\s+|>=\s*|:\s*|minimum\s+)?(10|\d(?:\.\d+)?)\b|\b(10|\d(?:\.\d+)?)\s*(?:cgpa|cpi)\b/i,
  );
  const must = required.filter(
    (line) =>
      /^(?:must have|required skills|mandatory skills)\s*:/i.test(line) &&
      !/\bor\b|\//i.test(line),
  );
  return {
    exp:
      experience?.[1] ??
      (/\b(?:freshers (?:welcome|eligible|can apply)|no experience required)\b/i.test(
        text,
      )
        ? "0"
        : ""),
    gpa: gpa && !/(?:\/|out of)\s*4\b/i.test(text) ? gpa[1] || gpa[2] : "",
    years: batch ? (batch[1] || batch[2]).match(/20\d\d/g).join(", ") : "",
    must: tags(must.join(" ")).join(", "),
    preferred: tags(input).join(", "),
  };
}

const lines = (s) =>
  s
    .split(/\n|(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);
export function attention(text) {
  const checks = [
    [
      /\b(?:sponsorship|work (?:permit|authorization|authorisation)|authorized to work|right to work)\b/i,
      "work authorization",
    ],
    [
      /\b(?:degree|bachelor|master|B\.?Tech|PhD|diploma|enrolled|pursuing|tier [1-3])\b/i,
      "education",
    ],
    [
      /\b(?:join(?:ing)? (?:by|within)|start date|availability|notice period|available for|commitment of)\b/i,
      "availability",
    ],
    [
      /\b(?:relocate|relocation|days (?:a week )?in (?:the )?office)\b/i,
      "location",
    ],
    [
      /\b(?:proficien(?:cy|t)|must have|mandatory skills|hands.on experience)\b/i,
      "required skills",
    ],
  ];
  return checks
    .filter(([pattern]) => pattern.test(text))
    .map(([, label]) => label);
}
// Auto-check only complete, explicitly structured requirements. Anything free-form needs review.
function explicitOnly(s) {
  const parts = lines(s.replace(/;\s*/g, "\n")).map((x) =>
    x.replace(/^[•*-]\s*|[.]$/g, "").trim(),
  );
  // Multiple thresholds may describe alternative education or experience paths.
  // Do not automatically qualify a candidate on the first threshold alone.
  const repeated = [/freshers|experience/i, /class of|batch of/i, /cgpa/i]
    .some((field) => parts.filter((part) => field.test(part)).length > 1);
  return (
    !repeated &&
    parts.some((x) => /freshers|experience|class of|batch of/i.test(x)) &&
    parts.every((x) =>
      /^(?:minimum qualifications|requirements|eligibility|qualifications):?$|^freshers (?:welcome|eligible|can apply)$|^no experience required$|^(?:minimum |at least )?\d{1,2}\+? years? of experience(?: required)?$|^(?:class|batch) of 20\d\d$|^(?:minimum )?cgpa(?: of|:)? (?:10|\d(?:\.\d+)?)(?:\/10)?$/i.test(
        x,
      ),
    )
  );
}

export function prepareJob(raw) {
  const description = raw.description || "";
  const info = splitJobs(description);
  return {
    ...raw, ...info, mode: workMode(raw), kind: jobType(raw),
    flags: attention(description), needsCheck: !explicitOnly(description),
  };
}

// Index the first supporting line once per profile, independent of the number of jobs.
export function profileIndex(profile) {
  const evidence = new Map();
  for (const line of profile.verified.split("\n")) {
    for (const key of tags(line)) {
      if (!evidence.has(key) && supports(line, key)) evidence.set(key, line.trim());
    }
  }
  return { evidence, skills: new Set(list(profile.skills).map(norm)) };
}

export function match(index, job) {
  const keys = [...new Set([...list(job.must), ...list(job.preferred)])];
  const evidence = keys.map((key) => ({ key, line: index.evidence.get(key) || "" }));
  const count = evidence.filter((row) => row.line).length;
  return { evidence, count, score: keys.length ? Math.round(count * 100 / keys.length) : null };
}

export function rank(profile, job) {
  const i = list(profile.cities).findIndex((city) => has(job.city, city));
  return i < 0 ? Infinity : i;
}

// Hard conflicts, missing profile data and items for manual review stay separate.
// A manual review can only resolve the last of these.
export function gate(p, j, index = profileIndex(p), confirmed = false, now = Date.now()) {
  const fail = [], missing = [], yes = [], review = [];
  function check(value, ok, label, field) {
    if (value === "" || value == null) missing.push(field);
    else if (!ok) fail.push(label);
    else yes.push(label);
  }

  if (!p.verified.trim()) missing.push("Résumé");
  if (j.closed || j.unavailable || !j.checked || now - j.checked > 36 * 3600000)
    fail.push("Posting unavailable or out of date");
  if (p.strict && list(p.cities).length && rank(p, j) === Infinity)
    fail.push("Outside your selected cities");
  if (p.mode && p.mode !== "Any") {
    if (!j.mode) review.push("work mode (" + p.mode + ")");
    else if (p.mode !== j.mode) fail.push("You selected " + p.mode + " work");
  }
  if (list(p.roles).length && !list(p.roles).some((t) => norm(j.title).includes(norm(t))))
    fail.push("Outside your job title preferences");

  const years = list(j.years);
  if (years.length)
    check(p.year, years.includes(String(p.year)), "Graduation in " + years.join(" or "), "Graduation year");
  if (j.exp !== "" && j.exp != null)
    check(p.exp, +p.exp >= +j.exp, +j.exp ? j.exp + "+ years of experience" : "Freshers welcome", "Experience in years");
  if (j.gpa)
    check(p.gpa, +p.gpa >= +j.gpa, "Minimum CGPA of " + j.gpa, "CGPA out of 10");

  // Public feeds do not reliably distinguish an annual package from fixed pay.
  if (!p.unlisted) {
    if (j.kind === "Internship") {
      if (+p.stipend) review.push("monthly stipend of at least ₹" + p.stipend);
    } else {
      if (+p.pay) review.push("CTC of at least ₹" + p.pay + " LPA");
      if (+p.fixed) review.push("fixed pay of at least ₹" + p.fixed + " LPA");
    }
  }
  for (const key of list(j.must)) {
    if (index.evidence.has(key) || index.skills.has(norm(key))) yes.push(key);
    else missing.push(key + " skill evidence");
  }
  if (j.needsCheck) review.push(...j.flags, "remaining employer requirements");
  const canConfirm = !fail.length && !missing.length && review.length > 0;
  const pass = !fail.length && !missing.length && (!review.length || confirmed);
  return { pass, fail, missing, yes, review, canConfirm, confirmed: canConfirm && confirmed };
}

export function screen(jobs, profile, confirmations, now = Date.now()) {
  if (!profile) return jobs;
  const index = profileIndex(profile);
  return jobs.map((job) => {
    const checks = gate(profile, job, index, confirmations.has(job), now);
    const status = checks.fail.length ? "excluded" : checks.pass ? "eligible" : "review";
    return { ...job, checks, status, coverage: match(index, job), cityRank: rank(profile, job) };
  });
}
