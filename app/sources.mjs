import { employers, provider } from "./boards.mjs";
const regions =
  /\b(india|bengaluru|bangalore|hyderabad|pune|gurgaon|gurugram|noida|mumbai|delhi|chennai|kolkata|ahmedabad|kochi|chandigarh|jaipur|thiruvananthapuram|indore|coimbatore)\b/i;
const tech =
  /engineer|developer|scientist|software|\b(?:sde|swe|devops|data|cloud|security|ai|ml|programmer|qa|sre|backend|frontend|technical analyst|technical research analyst|business intelligence|business analyst|systems? analyst|it analyst|analytics|machine learning|solutions architect)\b|full[ -]stack/i;
const unrelated =
  /\b(?:recruiter|talent acquisition|program advisor|field officer|sales specialist|data collector|data collection|physical security|security guard|instructor)\b/i;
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
      choices
        .filter(
          (x) =>
            regions.test(x?.location) ||
            /^(?:india|in)$/i.test(x?.address?.addressCountry),
        )
        .map((x) => regions.test(x.location) ? x.location : [x.location || x.address?.addressLocality, "India"].filter(Boolean).join(", ")),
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
export function normalize(board, j) {
  if (!Object.hasOwn(employers, board) || !j) return null;
  const ash = provider(board) === "Ashby";
  if (j.isListed === false || typeof j.title !== "string") return null;
  const city = ash ? indiaLocations(j) : j.location?.name;
  const link = ash ? j.jobUrl || j.applyUrl : j.absolute_url;
  const remoteId = ash
    ? j.id || String(j.jobUrl || "").split("?")[0].split("/").filter(Boolean).at(-1)
    : j.id;
  if (
    typeof city !== "string" || !regions.test(city) ||
    typeof link !== "string" || !https(link) ||
    !["string", "number"].includes(typeof remoteId) || !remoteId ||
    !validId(board, String(remoteId))
  )
    return null;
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
  provider(board) === "Ashby"
    ? /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)
    : /^\d{1,16}$/.test(id);
// Only fetch public listing endpoints for configured employers. Never follow a posting URL.
export async function readSource(board, request = fetch) {
  if (!Object.hasOwn(employers, board)) throw Error("Unknown employer");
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
    const job = normalize(board, row);
    if (job) unique.set(job.id, job);
  }
  return { jobs: [...unique.values()] };
}
