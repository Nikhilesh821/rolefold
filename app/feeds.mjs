import { indiaPlace, indianLocations } from "./india.mjs";
import { employers, provider } from "./boards.mjs";
const urls = {
  amazon:
    "https://www.amazon.jobs/en/search.json?country=IND&result_limit=50&base_query=software",
  google:
    "https://www.google.com/about/careers/applications/jobs/results/?location=India",
  capgemini: "https://careers.capgemini.com/search/?q=&locationsearch=India",
};
export function publicFeed(board) {
  if (provider(board) === "Lever")
    return "https://api.lever.co/v0/postings/" + board + "?mode=json";
  if (provider(board) === "SmartRecruiters")
    return (
      "https://api.smartrecruiters.com/v1/companies/" +
      board +
      "/postings?country=in&limit=100"
    );
  return urls[board];
}
export function partnerRows(board, data) {
  if (provider(board) === "Lever")
    return data.map((j) => ({
      id: j.id,
      title: j.text,
      link: j.hostedUrl,
      updated: j.createdAt,
      city:
        (!j.country && indianLocations(j.categories?.allLocations || [])) ||
        indiaPlace(j.categories?.location, j.country),
      employment: j.categories?.commitment,
      workplace: j.workplaceType,
      text: [
        j.descriptionPlain,
        ...(j.lists || []).flatMap((x) => [x.text, x.content]),
        j.additionalPlain,
      ].join("\n"),
    }));
  if (provider(board) === "SmartRecruiters") {
    if (!Array.isArray(data?.content) || data.content.some((row) =>
      !row?.visibility || (row.visibility === "PUBLIC" && !row.company?.identifier)))
      throw Error("Incomplete posting records");
    return data.content
      .filter(
        (j) =>
          j.visibility === "PUBLIC" &&
          j.company?.identifier?.toLowerCase() === board.toLowerCase(),
      )
      .map((j) => ({
        id: j.id,
        title: j.name,
        city: indiaPlace(j.location?.city, j.location?.country),
        updated: j.releasedDate,
        link:
          "https://jobs.smartrecruiters.com/" +
          j.company.identifier +
          "/" +
          j.id,
        employment: j.typeOfEmployment?.label,
        workplace: j.location?.hybrid
          ? "Hybrid"
          : j.location?.remote
            ? "Remote"
            : "",
        text: [j.name, j.department?.label, j.experienceLevel?.label]
          .filter(Boolean)
          .join(" · "),
        summary: true,
      }));
  }
  if (board === "amazon")
    return data.jobs.map((j) => ({
      id: j.id_icims,
      title: j.title,
      city: indiaPlace(j.city, j.country_code),
      updated: j.posted_date,
      link: /^\/[^/]/.test(j.job_path) ? "https://www.amazon.jobs" + j.job_path : "",
      employment: j.job_schedule_type,
      text: [
        j.basic_qualifications,
        j.description,
        "Preferred qualifications",
        j.preferred_qualifications,
      ].join("\n"),
    }));
  if (board === "google") {
    // Read the JSON embedded in public results. Never evaluate scripts.
    const match = data.match(
      /AF_initDataCallback\(\{key: 'ds:1', hash: '[^']*', data:(\[.*?\]), sideChannel:/s,
    );
    if (!match) throw Error("Unrecognized results");
    return JSON.parse(match[1])[0]
      .filter((j) => j[7] === "Google")
      .map((j) => ({
        id: j[0],
        title: j[1],
        city: j[9]
          .map((p) => indiaPlace(p[0], p[5]))
          .filter(Boolean)
          .join(" / "),
        link:
          "https://www.google.com/about/careers/applications/jobs/results/" +
          j[0],
        updated: j[12]?.[0] * 1000,
        text: [4, 10, 3].map((k) => j[k]?.[1]).join("\n"),
      }));
  }
  if (board === "capgemini") {
    const rows = [];
    for (const block of data.split("</tr>")) {
      const job = block.match(
        /href="(\/job\/[^"]+\/(\d+)\/)" class="jobTitle-link">([^<]+)</,
      );
      const location = block.match(/class="jobLocation">\s*([^<]+),\s*IN\s*</);
      if (job && location)
        rows.push({
          id: job[2],
          title: job[3],
          city: indiaPlace(location[1], "IN"),
          link: "https://careers.capgemini.com" + job[1],
          updated: block.match(/class="jobDate">\s*([^<]+)/)?.[1]?.trim(),
          text: job[3],
          summary: true,
        });
    }
    if (!rows.length) throw Error("Unrecognized results");
    return rows;
  }
  throw Error("Unknown feed");
}
const webLinks = {
  microsoft:
    /^https:\/\/apply\.careers\.microsoft\.com\/careers\/job\/(\d{6,22})\/?$/,
  accenture:
    /^https:\/\/www\.accenture\.com\/in-en\/careers\/jobdetails\?id=([a-zA-Z0-9_-]{5,75})$/,
  cognizant:
    /^https:\/\/careers\.cognizant\.com\/(?:global|india)-en\/jobs\/(\d{5,18})\/[a-z0-9-]+\/?$/,
  meta: /^https:\/\/(?:www\.metacareers\.com\/(?:jobs|profile\/job_details)\/|in\.linkedin\.com\/jobs\/view\/[a-z0-9-]+-at-meta-)(\d{6,22})\/?$/,
};
export function webRows(board, rows) {
  if (
    !Object.hasOwn(webLinks, board) ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 40
  )
    throw Error("Bad batch");
  return rows.map(({ title, city, link, summary }) => {
    const id =
      typeof link === "string" &&
      link.length < 400 &&
      link.match(webLinks[board])?.[1];
    if (
      !id ||
      typeof city !== "string" ||
      city.length > 130 ||
      !indiaPlace(city) ||
      !/\bindia\b/i.test(city) ||
      typeof title !== "string" ||
      title.length > 180 ||
      typeof summary !== "string" ||
      summary.length > 1800 ||
      !summary.trim()
    )
      throw Error("Invalid " + employers[board] + " posting");
    return {
      id,
      title,
      city: indianLocations([city]),
      link,
      text: summary,
      summary: true,
    };
  });
}
