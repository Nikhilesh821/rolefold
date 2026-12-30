import test from "node:test";
import assert from "node:assert/strict";
import {
  boards,
  direct,
  employers,
  webBoards,
} from "../app/boards.mjs";
import { indiaPlace, indianLocations } from "../app/india.mjs";
import { readSource, webPostings } from "../app/sources.mjs";
import { partnerRows } from "../app/feeds.mjs";
import { prepareJob, gate } from "../app/matching.mjs";
import { blank } from "../app/engine.mjs";

test("100 distinct employers, 96 direct sources, four reviewed imports and all seven priority companies", () => {
  assert.equal(new Set(Object.values(employers)).size, 100);
  assert.equal(direct.length, 96);
  assert.deepEqual([...direct, ...Object.keys(webBoards)], boards);
  for (const b of [
    "google",
    "microsoft",
    "amazon",
    "capgemini",
    "accenture",
    "meta",
    "cognizant",
  ])
    assert.ok(boards.includes(b));
});
test("unqualified remote, country mismatches, Indiana and shared city names are insufficient", () => {
  for (const place of [
    "remote",
    "APAC",
    "Indianapolis, Indiana",
    "Delhi, Ontario",
    "Hyderabad, Pakistan",
    "Anywhere except India",
  ])
    assert.equal(indiaPlace(place), "");
  assert.equal(indiaPlace("Bangalore", "US"), "");
  assert.equal(indiaPlace("Remote", "IN"), "Remote, India");
  assert.equal(
    indianLocations(["Singapore; Pune; Paris", "London, Montreal, Bangalore"]),
    "Pune / Bangalore",
  );
});
test("web imports accept only employer-specific India job links and keep verification mandatory", () => {
  const row = {
    title: "Software Engineer",
    city: "Pune, India",
    summary: "Java",
    link: "https://www.accenture.com/in-en/careers/jobdetails?id=ATCI-1234567_en",
  };
  const jobs = webPostings("accenture", [row, row]);
  assert.equal(jobs.length, 1);
  assert.equal(prepareJob(jobs[0]).needsCheck, true);
  assert.equal(gate(blank, prepareJob(jobs[0])).pass, false);
  for (const patch of [
    { city: "London" },
    { link: row.link + "&redirect=bad" },
    { link: "https://evil.example/" },
    { title: "Sales Manager" },
  ])
    assert.throws(() => webPostings("accenture", [{ ...row, ...patch }]));
  assert.throws(() => webPostings("meta", [row]));
  assert.throws(() => webPostings("stripe", [row]));
  assert.throws(() => webPostings("accenture", []));
  for (const [b, link] of [
    ["microsoft", "https://apply.careers.microsoft.com/careers/job/1234567890"],
    ["meta", "https://in.linkedin.com/jobs/view/engineer-at-meta-1234567890"],
    [
      "cognizant",
      "https://careers.cognizant.com/global-en/jobs/123456789/engineer/",
    ],
  ])
    assert.equal(webPostings(b, [{ ...row, link }])[0].board, b);
});
test("Lever import retains UUID and ignore a global remote role", async (t) => {
  const id = "8b535f0b-1c68-4982-95b0-91f9edb5945e";
  const j = {
    id,
    text: "Software Developer",
    categories: { location: "Pune" },
    descriptionPlain: "Build software",
    hostedUrl: "https://jobs.lever.co/cred/" + id,
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://api.lever.co/v0/postings/cred?mode=json");
    return Response.json([
      j,
      { ...j, id: id.replace("8", "9"), categories: { location: "Remote" } },
    ]);
  });
  assert.equal((await readSource("cred")).jobs.length, 1);
  assert.equal((await readSource("cred")).jobs[0].remoteId, id);
});
test("SmartRecruiters drops private, wrong-company and foreign openings", async (t) => {
  const j = {
    company: { identifier: "BoschGroup" },
    visibility: "PUBLIC",
    location: { city: "Pune", country: "in" },
    id: "123456",
    name: "Software Engineer",
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      content: [
        j,
        { ...j, id: "1", visibility: "PRIVATE" },
        { ...j, id: "2", company: { identifier: "other" } },
        { ...j, id: "3", location: { city: "Hyderabad", country: "PK" } },
      ],
    }),
  );
  const jobs = (await readSource("BoschGroup")).jobs;
  assert.equal(jobs.length, 1);
  assert.equal(
    jobs[0].link,
    "https://jobs.smartrecruiters.com/BoschGroup/123456",
  );
});
test("public career results parse fixed-format records and reject missing markup", () => {
  const google = ["123456789012345678", "Cloud Engineer"];
  google[7] = "Google";
  google[9] = [
    ["Pune, India", 0, 0, 0, 0, "IN"],
    ["Seattle", 0, 0, 0, 0, "US"],
  ];
  const html =
    "AF_initDataCallback({key: 'ds:1', hash: '2', data:" +
    JSON.stringify([[google]]) +
    ", sideChannel: {}})";
  assert.equal(partnerRows("google", html)[0].city, "Pune, India");
  assert.throws(() => partnerRows("google", "blocked"));
  const page =
    '<a href="/job/Pune-Developer/12345/" class="jobTitle-link">Developer</a><span class="jobLocation">Pune, IN</span></tr>';
  assert.equal(partnerRows("capgemini", page)[0].id, "12345");
  assert.throws(() => partnerRows("capgemini", ""));
  assert.equal(
    partnerRows("amazon", { jobs: [{ city: "Delhi", country_code: "USA" }] })[0]
      .city,
    "",
  );
});
