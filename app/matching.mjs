import { cityRank } from "./locations.mjs";
import { list, norm, resumeEvidence, tags } from "./engine.mjs";
import { isCurrent, jobType, workMode } from "./discovery.mjs";

const optionalHeading = /^(?:preferred qualifications|bonus points|good to have|nice to have|preferred skills)\s*:?$/i;
const requiredHeading = /^(?:requirements|required qualifications|minimum qualifications|what you need|must have|required skills|mandatory skills|eligibility|qualifications)\s*:?$/i;
const optionalText = /\b(?:preferred|preferably|ideally|bonus|optional|nice to have|good to have|a plus|up to|at most|maximum|not (?:required|mandatory|necessary)|or equivalent)\b/i;
const skillHeader = /^(?:must have|required skills|mandatory skills)\s*:\s*/i;
const skillSuffix = /\s+(?:(?:is|are)\s+)?(?:required|mandatory)$/i;

// Only turn a complete list of recognized names into hard requirements.
// Keep alternatives together: "Java or Python" is one criterion.
function skillList(value) {
  const text = value.replace(/\bCI\/CD\b/gi, "CI_CD");
  const either = /\bor\b|\//i.test(text);
  if (either && (/\band\b|\bor\b[^,]*,/i.test(text) ||
      (text.includes("/") && text.includes(",")))) return null;
  const names = text.split(/\s*(?:,\s*(?:(?:and|or)\s+)?|\band\b|\bor\b|\/)\s*/i)
    .map((s) => s.replace(/CI_CD/g, "CI/CD").trim());
  const keys = names.map((name) => tags(name).find((key) => norm(key) === norm(name)));
  if (keys.some((key) => !key)) return null;
  return { either, keys: [...new Set(keys)] };
}

const yearWords = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const duration = /(?<![\d.])\b(\d{1,2}(?:\.\d+)?)\s*(?:\+|plus|and above)?\s*(?:(?:to|[-–—])\s*\d+\+?\s*)?(?:years?|yrs?)\b/gi;
const experienceAfter = /^(?:of )?(?:(?:relevant|professional|industry|work|hands[- ]on|full[- ]time|software|engineering|management|development|prior|programming|commercial|related|practical|backend|frontend|technical|full[- ]stack|non[- ]internship|support|IT|ML|AI|ML\/AI|applied|research|strong|people|analytics|overall|proven|progressive|database|embedded|firmware|team|security|cybersecurity|enterprise|sales|offensive|backend or full[- ]stack) ){0,5}experience\b/i;
const workDomain = /^(?:(?:of|in) (?:technical program management|project management|product management|pre[- ]?sales|software (?:testing|engineering|development)|data (?:engineering|analysis|science)|(?:backend|frontend|full[- ]stack) development)|(?:building|shipping|developing|testing) (?:production )?(?:software|applications|services))\b/i;
const experienceBefore = /\bexperience\s*(?::|of)?\s*(?:minimum of|at least)?$/i;
const businessHistory = /\b(?:we have|our (?:company|firm|team) has|as a team|years? in business)\b/i;
const alternativePath = /\bor\s+(?:(?:at least|minimum)\s+)?\d+(?:\s*[-–—]\s*\d+)?\+?\s*(?:yrs?|years?)\b|\bor\b.*\b(?:degree|bachelor|master|phd)\b/i;

// Recognize candidate requirements, never a bare time span. The gate can rule
// out insufficient total experience but can't confirm domain expertise.
function minimumExperience(clauses) {
  const minimums = [];
  for (const raw of clauses) {
    const line = raw.replace(/\s+/g, " ").replace(
      /\b[a-z]+(?=(?:\s+to\s+[a-z\d]+|[-–—][a-z\d]+)?\+? years?\b)/gi,
      (word) => {
        const value = yearWords.indexOf(word.toLowerCase());
        return value < 0 ? word : String(value);
      },
    );
    if (businessHistory.test(line) || alternativePath.test(line)) continue;
    for (const hit of line.matchAll(duration)) {
      const before = line.slice(0, hit.index).trim();
      const after = line.slice(hit.index + hit[0].length).trim();
      if (experienceAfter.test(after) || experienceBefore.test(before)) minimums.push(+hit[1]);
      if (/^(?:have|at least|minimum of|you have)?$/i.test(before) &&
          workDomain.test(after))
        minimums.push(+hit[1]);
    }
  }
  if (minimums.length) return String(Math.max(...minimums));
}

// A bound is enforceable only when the whole line describes experience.
// Domain-specific prose, competing ranges and alternatives still need review.
function experienceRange(line) {
  const hit = line.match(/^(?:experience\s*:\s*(\d{1,2})\s*(?:to|[-–—])\s*(\d{1,2})\s*(?:yrs?|years?)|(\d{1,2})\s*(?:to|[-–—])\s*(\d{1,2})\s*(?:yrs?|years?) of experience(?: required)?)$/i);
  if (!hit) return null;
  const low = Number(hit[1] ?? hit[3]), high = Number(hit[2] ?? hit[4]);
  return high >= low ? { low, high } : null;
}

export function splitJobs(input) {
  const pieces = input.replace(/&(?:amp;)?nbsp;/gi, " ").split(/\n|;|(?<=[.!?])\s+(?=[A-Za-z0-9])/);
  const required = [], must = new Set(), alternatives = [];
  let optional = false, skillSection = false;
  for (const piece of pieces) {
    const line = piece.trim().replace(/^[•*-]\s*|[.]$/g, "").trim();
    if (!line) continue;
    if (optionalHeading.test(line) || requiredHeading.test(line)) {
      optional = optionalHeading.test(line);
      skillSection = /^(?:required skills|mandatory skills|must have)/i.test(line);
      continue;
    }
    // Split only independently qualified clauses, preserving comma-separated
    // skill lists, graduation years and alternatives.
    // Isolate independently qualified preferences without splitting "Java and Python".
    // "Experience (preferred)" qualifies the experience itself and stays optional.
    const independent = line
      .replace(/\s+\(([^()]+\s+(?:preferred|optional|a plus))\)$/i, ", $1")
      .replace(/\b(required|mandatory)\s+(?:and|but)\s+(?=[^,]+\b(?:preferred|optional|a plus)\b)/i, "$1, ");
    const clauses = independent.split(/,\s+(?=[^,]*\b(?:preferred|(?:preferably|ideally)\s+(?:in|with|using|at|within)|optional|a plus|is mandatory|is required|bonus|nice to have)\b)/i);
    for (const clause of clauses) {
      const explicit = skillHeader.test(clause) || skillSuffix.test(clause);
      if ((optional && !explicit) || optionalText.test(clause)) {
        continue;
      }
      required.push(clause);
      const body = clause.replace(skillHeader, "").replace(skillSuffix, "");
      const proficiency = /^(?:(?:strong|solid|demonstrated)\s+)?(?:proficien(?:t|cy) in|hands-on experience with)\s+/i;
      if (!explicit && !skillSection && !proficiency.test(body)) continue;
      const names = body.replace(proficiency, "")
        .replace(/\s*\((?:advanced|intermediate|basic)\)/gi, "")
        .replace(/\s+programming language$/i, "")
        .split(/,?\s+with (?:demonstrated|deep|strong)\b/i)[0];
      const skills = skillList(names.replace(/^(?:at least )?one of\s+/i, ""));
      if (!skills) continue;
      if (skills.either || /^(?:at least )?one of\s+/i.test(names)) alternatives.push(skills.keys);
      else for (const key of skills.keys) must.add(key);
    }
  }
  const text = required.join("\n");
  const experience = minimumExperience(required);
  const ranges = required.map(experienceRange).filter(Boolean);
  // A year range can describe a single academic year or several accepted cohorts.
  // Retain a manual check instead of treating one endpoint as the entire rule.
  const yearRange = /\b20\d\d\s*(?:[-–—]|to)\s*20\d\d\b/i;
  const batch = required.filter((line) => !yearRange.test(line)).join("\n").match(
    /(?:\b(?:batch|class) of\s+|\bgraduating in\s+)(20\d\d(?:\s*(?:,|\/|and|or|&)\s*20\d\d)*)\b|\b(20\d\d(?:\s*(?:,|\/|and|or|&)\s*20\d\d)*)\s+(?:graduates?|batch(?:es)?)\b/i,
  );
  const gradeText = required.filter((s) => !/(?:\/|out of)\s*4\b/i.test(s)).join("\n");
  const grades = [...gradeText.matchAll(
    /\b(?:cgpa|cpi)\s*(?:of\s+|>=\s*|:\s*|minimum\s+)?(10|\d(?:\.\d+)?)\b|\b(10|\d(?:\.\d+)?)\s*(?:cgpa|cpi)\b/gi,
  )].map((hit) => Number(hit[1] || hit[2]));
  return {
    exp:
      experience ??
      (/\b(?:freshers (?:welcome|eligible|can apply)|no experience required)\b/i.test(
        text,
      )
        ? "0"
        : ""),
    ...(ranges.length === 1 && Number(experience) === ranges[0].low ? { maxExp: ranges[0].high } : {}),
    gpa: grades.length ? String(Math.max(...grades)) : "",
    years: batch ? (batch[1] || batch[2]).match(/20\d\d/g).join(", ") : "",
    must: [...must].join(", "),
    alternatives: [...new Map(alternatives.map((group) => [[...group].sort().join("|"), group])).values()],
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
      experienceRange(x) ||
      (skillHeader.test(x) && skillList(x.replace(skillHeader, ""))) ||
      /^(?:minimum qualifications|requirements|eligibility|qualifications):?$|^freshers (?:welcome|eligible|can apply)$|^no experience required$|^(?:minimum |at least )?\d{1,2}\+? years? of experience(?: required)?$|^(?:class|batch) of 20\d\d$|^(?:minimum )?cgpa(?: of|:)? (?:10|\d(?:\.\d+)?)(?:\/10)?$/i.test(
        x,
      ),
    )
  );
}

// Only treat labelled, unambiguous amounts as hard limits. With a range,
// compare the upper bound for exclusion and require review inside the range.
export function offerTerms(description) {
  const terms = {};
  const annual = /^(?:annual )?(ctc|fixed(?: pay| salary)?|total package)\s*[:=-]\s*(?:₹|INR|Rs\.?)?\s*(\d+(?:\.\d+)?)(?:\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?))?\s*(?:LPA|lakhs? per annum)\.?$/i;
  const monthly = /^(?:monthly )?stipend\s*[:=-]\s*(?:₹|INR|Rs\.?)\s*(\d[\d,]*)(?:\s*(?:[-–—]|to)\s*(\d[\d,]*))?\s*(?:\/\s*mo(?:nth)?|per month|monthly)\.?$/i;
  const add = (key, low, high = low) => {
    if (!Number.isFinite(low) || !Number.isFinite(high) || high < low) return;
    terms[key] = Object.hasOwn(terms, key) ? null : { low, high };
  };
  for (const line of description.split(/[\n;]/).map((s) => s.trim())) {
    const pay = line.match(annual);
    const stipend = line.match(monthly);
    const date = line.match(/^(?:start date|must join by|joining deadline)\s*:?\s*(\d{4}-\d\d-\d\d)$/i)?.[1];
    if (pay) add(/^fixed/i.test(pay[1]) ? "fixed" : "pay", +pay[2], +(pay[3] || pay[2]));
    if (stipend) add("stipend", Number(stipend[1].replaceAll(",", "")),
      Number((stipend[2] || stipend[1]).replaceAll(",", "")));
    if (date && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date))
      terms.start = Object.hasOwn(terms, "start") ? null : date;
  }
  return terms;
}

export function payLabels(terms) {
  return ["pay", "fixed", "stipend"].filter((key) => terms?.[key]).map((key) => {
    const { low, high } = terms[key];
    const amount = low === high ? low : low + "–" + high;
    return key === "stipend" ? "Stipend ₹" + amount + "/mo" :
      (key === "pay" ? "CTC " : "Fixed ") + "₹" + amount + " LPA";
  });
}

const seniorTitle = /\b(?:senior|sr|staff|principal|lead|manager|director|head|architect)\b/i;

// These hints affect ordering only. A title alone is never proof of eligibility.
function entryHint(title, info, kind) {
  if (seniorTitle.test(title) || Number(info.exp) > 0) return "";
  if (info.exp === "0") return "Experience starts at 0 years";
  if (kind === "Internship") return "Internship";
  if (/\b(?:freshers?|new grad(?:uate)?|graduate|entry[- ]level|campus|junior|trainee|apprentice)\b/i.test(title))
    return "Early-career title";
  return "";
}

export function prepareJob(raw) {
  const description = raw.description || "";
  const title = raw.title || "";
  const info = splitJobs(description);
  const kind = jobType(raw);
  // Check advertised title constraints separately so an optional section at
  // the end of the description cannot suppress them.
  const titleRules = /\b(?:years?|yrs?|20\d\d|cgpa|cpi)\b/i.test(title) ? splitJobs(title) : null;
  if (titleRules) {
    if (+titleRules.exp > +info.exp) info.exp = titleRules.exp;
    if (+titleRules.gpa > +info.gpa) info.gpa = titleRules.gpa;
    if (titleRules.years && !info.years) info.years = titleRules.years;
    else if (titleRules.years && info.years !== titleRules.years) info.titleYears = titleRules.years;
  }
  return {
    ...raw, ...info, mode: workMode(raw), kind, entryHint: entryHint(title, info, kind),
    terms: offerTerms(description), flags: attention(description),
    needsCheck: !!raw.summary || !!titleRules || seniorTitle.test(title) || !explicitOnly(description),
  };
}

// Index the first supporting line once per profile, independent of the number of jobs.
export function profileIndex(profile) {
  const evidence = resumeEvidence(profile.verified);
  const source = [profile.base, profile.verified].join("\n");
  const mentions = new Set(tags(source).map(norm));
  if (/\bgo\b/i.test(source)) mentions.add("go");
  // Old profiles may have automatically imported goals or negative claims.
  // Do not use the same unsupported mention as independent confirmation.
  const skills = new Set(list(profile.skills).map(norm).filter((key) => !mentions.has(key)));
  return { evidence, skills };
}

export function match(index, job) {
  const groups = job.alternatives || [];
  const keys = new Set([...list(job.must), ...list(job.preferred)]);
  for (const key of groups.flat()) if (!list(job.must).includes(key)) keys.delete(key);
  const evidence = [...keys].map((key) => ({ key, line: index.evidence.get(key) || "" }));
  for (const group of groups) {
    const hit = group.find((key) => index.evidence.has(key));
    evidence.push({ key: group.join(" or "), line: index.evidence.get(hit) || "" });
  }
  const count = evidence.filter((row) => row.line).length;
  return { evidence, count, score: evidence.length ? Math.round(count * 100 / evidence.length) : null };
}

export function rank(profile, job) {
  return cityRank(list(profile.cities), job.city);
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
  if (!isCurrent(j, now))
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
  if (j.titleYears && p.year && !list(j.titleYears).includes(String(p.year)))
    fail.push("Graduation year in title: " + j.titleYears);
  if (j.exp !== "" && j.exp != null)
    check(p.exp, +p.exp >= +j.exp, +j.exp ? j.exp + "+ years of experience" : "Freshers welcome", "Experience in years");
  if (j.maxExp != null && p.exp !== "" && p.exp != null && +p.exp > j.maxExp)
    fail.push("Maximum experience of " + j.maxExp + " years");
  if (j.gpa)
    check(p.gpa, +p.gpa >= +j.gpa, "Minimum CGPA of " + j.gpa, "CGPA out of 10");

  if (j.terms?.start) {
    check(p.start, p.start <= j.terms.start, "Available by " + j.terms.start, "Available from");
  }
  function payCheck(key, label) {
    const minimum = Number(p[key]);
    if (!(minimum > 0)) return;
    const range = j.terms?.[key];
    if (range) {
      if (range.high < minimum) fail.push(label);
      else if (range.low >= minimum) yes.push(label);
      else review.push(label);
    } else if (!p.unlisted || /₹|\b(?:salary|CTC|LPA|stipend|INR|fixed pay)\b/i.test(j.description || "")) {
      review.push(label);
    }
  }
  if (j.kind === "Internship" || j.terms?.stipend) {
    payCheck("stipend", "monthly stipend of at least ₹" + p.stipend);
  }
  if (j.kind !== "Internship" || j.terms?.pay || j.terms?.fixed) {
    payCheck("pay", "CTC of at least ₹" + p.pay + " LPA");
    payCheck("fixed", "fixed pay of at least ₹" + p.fixed + " LPA");
  }
  if (j.summary) review.push("the full original posting, current availability and missing details");
  for (const key of list(j.must)) {
    if (index.evidence.has(key) || index.skills.has(norm(key))) yes.push(key);
    else missing.push(key + " skill evidence");
  }
  for (const group of j.alternatives || []) {
    const hit = group.find((key) => index.evidence.has(key) || index.skills.has(norm(key)));
    if (hit) yes.push(hit);
    else missing.push(group.join(" or ") + " skill evidence");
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
