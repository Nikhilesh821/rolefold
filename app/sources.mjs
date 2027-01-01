import { partnerRows, publicFeed, webRows } from "./feeds.mjs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { employers, provider, webBoards } from "./boards.mjs";
import { indiaLocation } from "./locations.mjs";
const tech =
  /engineer|developer|scientist|software|\b(?:sde|swe|devops|data|cloud|security|ai|ml|programmer|qa|sre|backend|frontend|technical analyst|soc analyst|cybersecurity|programmer analyst|technical research analyst|business intelligence|business analyst|systems? analyst|it analyst|analytics|machine learning|solutions architect)\b|full[ -]stack/i;
const unrelated =
  /\b(?:recruiter|talent acquisition|program advisor|field officer|sales specialist|data collector|data collection|physical security|field service engineer|(?:electrical|mechanical) design engineer|sales engineer|civil engineer|mechanical engineer|security guard|instructor)\b/i;
export function relevantTitle(title) {
  return typeof title === "string" && tech.test(title) && !unrelated.test(title);
}
export const clean = (s) =>
  String(s || "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replace(/<\/?(?:br|li|div|h[1-6]|p)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|#160);/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replaceAll("&quot;", '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, 18000);
function indiaLocations(j) {
  const choices = [
    { location: j.location, address: j.address?.postalAddress },
    ...(Array.isArray(j.secondaryLocations) ? j.secondaryLocations : []),
  ];
  return [
    ...new Set(
      choices.map((x) => indiaLocation(
        x?.location || x?.address?.addressLocality, x?.address?.addressCountry,
      )).filter(Boolean),
    ),
  ].join(" / ");
}
function https(s) {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
}
function listingIdentity(board, row) {
  const ash = provider(board) === "Ashby";
  const link = ash ? row.jobUrl || row.applyUrl : row.absolute_url;
  const remoteId = ash
    ? row.id || String(row.jobUrl || "").split("?")[0].split("/").filter(Boolean).at(-1)
    : row.id;
  if (typeof link !== "string" || !https(link) ||
      !["string", "number"].includes(typeof remoteId) || !remoteId ||
      !validId(board, String(remoteId))) return null;
  return { link, remoteId };
}

export function normalize(board, j) {
  if (!Object.hasOwn(employers, board) || !j) return null;
  const ash = provider(board) === "Ashby";
  if (j.isListed === false || typeof j.title !== "string") return null;
  const city = ash ? indiaLocations(j) : indiaLocation(j.location?.name);
  const identity = listingIdentity(board, j);
  if (!city || !identity) return null;
  const { link, remoteId } = identity;
  const title = clean(j.title).slice(0, 300);
  if (!relevantTitle(title)) return null;
  return {
    id: board + "-" + remoteId,
    board,
    remoteId,
    company: employers[board],
    title,
    city: city.trim().slice(0, 350),
    link,
    description: ash
      ? String(j.descriptionPlain || "").trim().slice(0, 18000) || clean(j.descriptionHtml)
      : clean(j.content),
    updated: String((ash ? j.publishedAt : j.updated_at) || ""),
    source: provider(board),
    ...(ash
      ? {
          workplace: String(j.workplaceType || (j.isRemote ? "Remote" : "")),
          employment: String(j.employmentType || ""),
          published: String(j.publishedAt || ""),
        }
      : {}),
  };
}
export const validId = (board, id) =>
  provider(board) === "Reviewed web import"
    ? /^[a-zA-Z0-9_-]{5,75}$/.test(id)
    : provider(board) === "Company careers"
      ? /^\d{1,22}$/.test(id)
      : ["Ashby", "Lever"].includes(provider(board))
        ? /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)
        : /^\d{1,16}$/.test(id);
// Only fetch public listing endpoints for configured employers. Never follow a posting URL.
export async function readSource(board, request = fetch) {
  if (!Object.hasOwn(employers, board)) throw Error("Unknown employer");
  const type = provider(board);
  if (Object.hasOwn(webBoards, board)) {
    const url = process.env["ROLEFOLD_IMPORT_" + board.toUpperCase()];
    return url ? readReviewedFeed(board, url, request) : readImport(board);
  }
  if (!["Greenhouse", "Ashby"].includes(type)) {
    const html = board === "google" || board === "capgemini";
    const response = await request(publicFeed(board), {
      method: "GET", signal: AbortSignal.timeout(15000), cache: "no-store",
      redirect: "error", credentials: "omit",
      headers: { Accept: html ? "text/html" : "application/json" },
    });
    if (!response.ok) throw Error("Feed unavailable");
    const data = html ? await response.text() : await response.json();
    return { jobs: postings(board, partnerRows(board, data)) };
  }
  const url = provider(board) === "Ashby"
    ? "https://api.ashbyhq.com/posting-api/job-board/" + board
    : "https://boards-api.greenhouse.io/v1/boards/" + board + "/jobs?content=true";
  const response = await request(url, {
    method: "GET",
    signal: AbortSignal.timeout(12500),
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw Error("Board unavailable");
  const data = await response.json();
  if (!Array.isArray(data?.jobs)) throw Error("Missing jobs list");
  if (data.jobs.length && !data.jobs.some((row) => typeof row?.title === "string"))
    throw Error("Invalid job records");
  const unique = new Map();
  for (const row of data.jobs) {
    // A truncated or changed response is not evidence of a mass closure.
    // Validate before filtering out unrelated roles and non-Indian locations.
    if (row != null && row.isListed !== false &&
        (typeof row.title !== "string" || !row.title.trim() || !listingIdentity(board, row))) {
      throw Error("Invalid job record");
    }
    const job = normalize(board, row);
    if (job) unique.set(job.id, job);
  }
  return { jobs: [...unique.values()] };
}

function postings(board, rows) {
  const result = new Map();
  for (const row of rows) {
    const id = String(row.id);
    if (!row.id || !validId(board, id) || !row.title?.trim() || !https(row.link))
      throw Error("Invalid job record");
    if (
      !row.city ||
      !relevantTitle(row.title)
    )
      continue;
    const description = clean(row.text);
    result.set(id, {
      id: board + "-" + id,
      board,
      remoteId: id,
      company: employers[board],
      title: clean(row.title),
      link: row.link,
      city: row.city,
      updated: Number.isFinite(new Date(row.updated).getTime())
        ? new Date(row.updated).toISOString() : "",
      summary: Boolean(row.summary),
      source: provider(board),
      workplace: row.workplace,
      employment: row.employment,
      description: row.summary
        ? description +
          "\nListing summary only. Check qualifications and availability on the posting."
        : description,
    });
  }
  return [...result.values()];
}
export function webPostings(board, rows) {
  const jobs = postings(board, webRows(board, rows));
  if (!jobs.length) throw Error("No validated tech roles");
  return jobs;
}

// Only an operator-configured, reviewed dataset can supply an import.
// Never follow a browser-provided URL or refresh the original review date.
export async function readReviewedFeed(board, url, request = fetch, now = Date.now()) {
  if (!Object.hasOwn(webBoards, board) || !https(url)) throw Error("Invalid reviewed source");
  const response = await request(url, {
    headers: { Accept: "application/json" }, cache: "no-store", credentials: "omit",
    redirect: "error", signal: AbortSignal.timeout(12000),
  });
  if (!response.ok || !response.body) throw Error("Import unavailable");
  const reader = response.body.getReader();
  const text = new TextDecoder("utf-8", { fatal: true });
  let body = "", size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 200000) throw Error("Import too large");
      body += text.decode(value, { stream: true });
    }
    return reviewedRows(board, JSON.parse(body + text.decode()), now);
  } finally {
    await reader.cancel().catch(() => {});
  }
}


export async function readImport(board, directory = join(process.cwd(), ".rolefold"), now = Date.now()) {
  if (!Object.hasOwn(webBoards, board)) throw Error("Unknown import");
  const file = join(directory, board + ".json");
  if ((await stat(file)).size > 200000) throw Error("Import too large");
  return reviewedRows(board, JSON.parse(await readFile(file, "utf8")), now);
}

function reviewedRows(board, { reviewedAt, rows }, now) {
  if (typeof reviewedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(reviewedAt))
    throw Error("Invalid UTC review time");
  const reviewed = Date.parse(reviewedAt);
  if (!Number.isFinite(reviewed) || reviewed > now || now - reviewed > 36 * 3600000)
    throw Error("Review expired");
  return { jobs: webPostings(board, rows).map((job) => ({ ...job, reviewed })) };
}
