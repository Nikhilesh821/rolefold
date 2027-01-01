import { norm } from "./engine.mjs";

const minute = 60_000;
const maxCatalogAge = 36 * 60 * minute;

export const refreshDue = (source, now) => !source.checked || source.state === "stale" ||
  (source.state === "ok" && now - (source.reviewed ?? source.jobs?.[0]?.reviewed ?? now) > maxCatalogAge) ||
  now - source.checked >= (source.state === "ok" ? 10 : 1) * minute;

export const sourceState = (source, now) =>
  source.state === "ok" && now - (source.reviewed ?? source.success) > maxCatalogAge ? "stale" : source.state;

export const isCurrent = (job, now = Date.now()) =>
  !job.closed && !job.unavailable && Number.isFinite(job.checked) &&
  job.checked > 0 && now - job.checked <= maxCatalogAge &&
  (job.reviewed == null || (job.reviewed <= now && now - job.reviewed <= maxCatalogAge));

export function untrackedJobs(jobs, tracked) {
  const ids = new Set(tracked.map((j) => j.id));
  const links = new Set(tracked.map((j) => j.link).filter(Boolean));
  return jobs.filter((job) => {
    if (ids.has(job.id) || (job.link && links.has(job.link))) return false;
    ids.add(job.id);
    if (job.link) links.add(job.link);
    return true;
  });
}

export function currentCatalog(data, now) {
  if (!data) return null;
  const jobs = data.jobs.filter((job) => isCurrent(job, now));
  const sources = data.sources.map((source) =>
    sourceState(source, now) === "stale"
      ? { ...source, state: "stale", count: 0 } : source);
  return { ...data, jobs, sources, active: jobs.length,
    responded: sources.filter((source) => source.state === "ok").length };
}

const indiaTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});
export const timestamp = (value) => {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "";
  return indiaTime.format(new Date(value)) + " IST";
};
export function needsRefresh(data, now = Date.now()) {
  return data.sources.some((source) => refreshDue(source, now));
}
export function isNew(job, now = Date.now()) {
  return job.baseline === false && job.firstSeen > 0 && now - job.firstSeen < 48 * 60 * minute;
}
export function workMode(job) {
  const place = job.workplace || (job.city + " " + job.title);
  if (/\bhybrid\b/i.test(place)) return "Hybrid";
  if (/\bremote\b/i.test(place)) return "Remote";
  if (/\bon[ -]?site\b/i.test(place)) return "On-site";
  return "";
}
export const jobType = (job) => {
  const text = [job.employment, job.title].join(" ");
  if (/\bintern(ship)?\b/i.test(text)) return "Internship";
  if (/part[ -]?time/i.test(text)) return "Part-time";
  if (/contract/i.test(text)) return "Contract";
  if (/full[ -]?time/i.test(text)) return "Full-time";
  return "";
};
const updated = (job) => Date.parse(job.updated) || job.firstSeen || 0;

export function filterJobs(jobs, { query = "", board, mode, savedOnly, sort, status }, saved = []) {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  const seen = new Set(saved);
  return jobs.filter((job) => {
    if ((status && job.status !== status) || (savedOnly && !seen.has(job.id)) || (board && job.board !== board) ||
        (mode && workMode(job) !== mode)) return false;
    if (!terms.length) return true;
    const text = norm([job.title, job.company, job.city, jobType(job),
      workMode(job), job.description].join(" "));
    return terms.every((term) => text.includes(term));
  }).sort((a, b) =>
    (sort === "entry" && (Number(!!b.entryHint) - Number(!!a.entryHint) ||
      Number(b.exp === "0") - Number(a.exp === "0"))) ||
    ((sort === "best" || sort === "entry") && (a.cityRank - b.cityRank ||
      (b.coverage?.score ?? -1) - (a.coverage?.score ?? -1))) ||
    (sort === "company" ? a.company.localeCompare(b.company) : updated(b) - updated(a)) ||
    a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
  );
}

export async function fetchCatalog(refresh, signal, request = fetch) {
  const response = await request("/api/discovery", {
    method: refresh ? "POST" : "GET",
    headers: refresh ? { "X-Rolefold-Refresh": "1" } : {},
    cache: "no-store", signal,
  });
  if (!response.ok) throw Error("Catalog unavailable");
  const data = await response.json();
  if (!Array.isArray(data.sources) || !Array.isArray(data.jobs) || data.active !== data.jobs.length)
    throw Error("Incomplete listing data");
  return data;
}
