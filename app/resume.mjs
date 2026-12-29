import { has, list, norm, resumeEvidence, sectionTitle, supports, tags } from "./engine.mjs";
import { match } from "./matching.mjs";

const bullet = /^\s*[•●▪*-]\s+/;
const skillsHeading = /^(?:(?:core|technical|key|professional) )?skills?\s*:?$/i;
const projectsHeading = /^(?:(?:academic|personal|selected|key|relevant) )?projects?\s*:?$/i;

export const defaults = { order: true, concise: true, includeEmail: false, additions: [] };

// Only candidate-verified terms from the job checklist may be opted in.
// A mention anywhere in either source, even a denial, disqualifies that shortcut.
export function additionsFor(profile, job) {
  const confirmed = new Set(list(profile.skills).map(norm));
  const checklist = new Set([...list(job.must), ...list(job.preferred), ...(job.alternatives || []).flat()]);
  const source = [profile.base, profile.verified].join("\n");
  return [...checklist].filter((key) =>
    confirmed.has(norm(key)) && tags(key).includes(key) && !has(source, key));
}

function concise(line) {
  if (!bullet.test(line) || /https?:|@/i.test(line)) return line;
  return line.replace(/\bin order to\b/gi, "to")
    .replace(/\butilized\b/gi, (word) => word.startsWith("U") ? "Used" : "used")
    .replace(/\bwith the help of\b/gi, "with");
}

// Only move complete blocks. A wrapped line, missing title or unclear boundary
// keeps the original order so that achievements stay with their project.
function orderProjects(rows, weight) {
  const groups = [];
  // Place blank separators back in the same positions between whole projects.
  const leading = [], trailing = [];
  let blanks = [];
  for (const row of rows) {
    if (!row.trim()) { blanks.push(row); continue; }
    if (bullet.test(row)) {
      if (!groups.length || blanks.length) return rows;
      groups.at(-1).push(row);
    } else {
      if (!/^[A-Z0-9][^@]{0,99}$/.test(row) || /[.!?]$|https?:/.test(row)) return rows;
      if (!groups.length) leading.push(...blanks);
      else trailing.push(blanks);
      blanks = [];
      groups.push([row]);
    }
  }
  if (groups.length < 2 || groups.some((group) => group.length < 2)) return rows;
  const ordered = groups.map((group) => ({ group, score: weight(group) }))
    .sort((a, b) => b.score - a.score);
  trailing.push(blanks);
  return leading.concat(ordered.flatMap(({ group }, i) => group.concat(trailing[i])));
}

function reorder(rows, title, weight) {
  if (skillsHeading.test(title)) {
    return rows.map((row) => {
      const parts = row.split(",").map((word) => word.trim());
      if (parts.length < 2 || !parts.every((part) =>
        tags(part).some((key) => norm(key) === norm(part)))) return row;
      return parts.sort((a, b) => weight([b]) - weight([a])).join(", ");
    });
  }
  if (!projectsHeading.test(title) && !/experience|internships?/i.test(title)) return rows;
  const sorted = projectsHeading.test(title) ? orderProjects(rows, weight) : rows.slice();
  // Sort adjacent bullets only inside the same unambiguous entry.
  for (let i = 0; i < sorted.length;) {
    if (!bullet.test(sorted[i])) { i++; continue; }
    const start = i;
    while (i < sorted.length && bullet.test(sorted[i])) i++;
    if (i - start < 2 || (sorted[i] && !/^[A-Z0-9][^.!?]{0,99}$/.test(sorted[i]))) continue;
    const group = sorted.slice(start, i).map((row) => ({ row, score: weight([row]) }));
    sorted.splice(start, group.length, ...group.sort((a, b) => b.score - a.score).map(({ row }) => row));
  }
  return sorted;
}

function draft(profile, job, options) {
  const required = new Set([...list(job.must), ...(job.alternatives || []).flat()]);
  const target = new Set([...required, ...list(job.preferred)]);
  const weight = (rows) => {
    const hits = new Set();
    for (const row of rows) for (const key of tags(row)) {
      if (target.has(key) && supports(row, key)) hits.add(key);
    }
    return [...hits].reduce((n, key) => n + (required.has(key) ? 3 : 1), 0);
  };
  const sections = [{ title: "", rows: [] }];
  for (const line of profile.verified.split(/\r?\n/)) {
    if (sectionTitle(line)) sections.push({ title: line.trim(), rows: [] });
    else sections.at(-1).rows.push(line);
  }

  const changes = [];
  if (profile.base && profile.base !== profile.verified) changes.push("Used your verified profile edits.");
  let shortened = 0;
  for (const section of sections) {
    if (options.order) {
      const sorted = reorder(section.rows, section.title, weight);
      if (sorted.some((line, i) => line !== section.rows[i])) {
        changes.push("Prioritized matching evidence in " + section.title.replace(/:$/, "") + ".");
        section.rows = sorted;
      }
    }
    if (options.concise) section.rows = section.rows.map((line) => {
      const next = concise(line);
      if (next !== line) shortened++;
      return next;
    });
  }
  if (shortened) changes.push("Shortened " + shortened + (shortened === 1 ? " bullet." : " bullets."));
  const added = additionsFor(profile, job).filter((key) => options.additions.includes(key));
  if (added.length) {
    let skills = sections.find(({ title }) => skillsHeading.test(title));
    if (!skills) {
      skills = { title: "Technical skills", rows: [] };
      sections.push(skills);
    }
    skills.rows.unshift(added.join(", "));
    changes.push("Added from your confirmed skills — " + added.join(", ") + ".");
  }
  if (options.includeEmail && canAddEmail(profile)) {
    const contact = sections[0].rows;
    contact.splice(Math.min(1, contact.length), 0, profile.email.trim());
    changes.push("Included your profile email.");
  }
  const text = sections.flatMap(({ title, rows }) => title ? [title, ...rows] : rows).join("\n").trim();
  return { text, changes, added };
}

const emailPattern = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi;
export function canAddEmail(profile) {
  return !!profile.email && profile.email.trim().match(emailPattern)?.[0] === profile.email.trim()
    && !profile.verified.match(emailPattern);
}

function inspect(text, profile, job) {
  const issues = [];
  if (text.trim().length < 40 || text.length > 60000 || /[\p{Cc}�]/u.test(text.replace(/[\t\r\n]/g, "")))
    issues.push("Check the text length and unreadable characters in Profile.");
  const emails = text.toLowerCase().match(emailPattern) || [];
  if (profile.email && !emails.includes(profile.email.trim().toLowerCase()))
    issues.push("Include your verified email in the résumé text in Profile.");
  const evidence = resumeEvidence(text);
  return { text, issues, ...match({ evidence }, job) };
}

export function compare(profile, job, options = defaults) {
  const original = inspect(profile.base || profile.verified, profile, job);
  // Keep the benchmark for comparison, but never endorse claims the user corrected.
  const normalized = (value) => value.trim().replace(/\r\n?/g, "\n");
  original.superseded = normalized(original.text) !== normalized(profile.verified);
  const { text, changes, added } = draft(profile, job, options);
  const tailored = inspect(text, profile, job);
  // An automatic reordering must never turn a goal or denial into new evidence.
  const expected = new Set([...resumeEvidence(profile.verified).keys(), ...added]);
  const actual = resumeEvidence(text);
  if (expected.size !== actual.size || [...expected].some((key) => !actual.has(key)))
    tailored.issues.push("Skill evidence changed unexpectedly. Undo the edit or disable reordering.");
  return { original, tailored, changes };
}

export function recommend({ original, tailored }, files) {
  if (original.superseded || !files.original?.blob) return files.tailored?.blob ? "Tailored" : null;
  return files.tailored?.blob && tailored.score > original.score ? "Tailored" : "Original";
}
