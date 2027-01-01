import test from "node:test";
import assert from "node:assert/strict";
import {
  classify,
  matchApps,
  suggest,
  recordMail,
  undoMail,
  recorded,
  invalidUpdate,
} from "../app/mail-status.mjs";
import {
  parseEmail,
  readGmail,
  gmailQuery,
  validClient,
} from "../app/mail-input.mjs";

const date = Date.parse("2026-12-26T06:00:00Z");
const a = {
  job: {
    id: "test",
    company: "Acme",
    title: "Backend Engineer",
    remoteId: "238851",
  },
  status: "Confirmation pending",
  date: date - 86400000,
  blob: new Blob(["sample"]),
  text: "sample",
  answers: { name: "Demo" },
  choice: "Tailored",
  a: 75,
  b: 88,
  timeline: [{ date: date - 86400000, status: "Prepared" }],
};
const b = {
  ...a,
  job: { ...a.job, id: "test2", title: "Data Analyst", remoteId: "130725" },
};
const appList = [a, b];
const mail = {
  subject: "Interview invitation · Acme · Backend Engineer",
  messageId: "<mail@example.test>",
  from: "Team <hello@example.test>",
  text: "Please choose a time slot",
  date,
  source: "Gmail",
};
const m = await suggest(mail, appList);
const input = {
  jobId: "test",
  message: m,
  status: "Interview",
  verified: true,
  submittedAt: date - 600000,
};
const commit = (apps = appList, change = {}) =>
  recordMail(apps, { ...input, ...change }, date + 3600000);
for (const [text, status] of [
  ["We’ve received your application for Backend Engineer", "Applied"],
  ["Thank you for applying to Acme", "Applied"],
  ["Application received: Data Analyst at Acme", "Applied"],
  ["You have been invited to an online assessment", "Assessment"],
  ["Schedule your phone screen with us", "Interview"],
  ["Invitation to interview with Acme", "Interview"],
  ["Acme — Offer of employment", "Offer"],
  ["We regret to inform you that you were not selected", "Rejected"],
  [
    "Thanks for applying. We are not moving forward with your application.",
    "Rejected",
  ],
  ["Your application has been withdrawn", "Withdrawn"],
  ["Job alert: Interview tips for Acme", ""],
  ["Complete your application for Acme", ""],
  ["Your interview has been canceled", ""],
  ["Finish applying now", ""],
  ["New message from Acme", ""],
  ["Interview invitation and assessment link", ""],
])
  test("classify · " + text, () => assert.equal(classify(text), status));

test("quoted prior correspondence does not become new evidence", () => {
  assert.equal(
    classify(
      "Availability",
      "Can you call?\nOn Dec 20, Acme wrote:\nOffer letter",
    ),
    "",
  );
  assert.equal(
    classify("Checking in", "Any update?\n> Interview invitation"),
    "",
  );
});
test("match by company and job identity, never just employer or ambiguous role", () => {
  assert.equal(m.selected, "test");
  assert.equal(
    matchApps({ subject: "Thank you for applying to Acme" }, appList).selected,
    "",
  );
  assert.equal(
    matchApps({ subject: "Application 130725 — Acme" }, appList).selected,
    "test2",
  );
  assert.equal(
    matchApps(mail, [a, { ...a, job: { ...a.job, id: "duplicate" } }]).selected,
    "",
  );
  assert.equal(
    matchApps(
      { ...mail, subject: "Interview invitation Backend Engineer" },
      appList,
    ).selected,
    "",
  );
});
test("user confirmation required, no cross-workspace or invalid status updates", () => {
  for (const patch of [
    { verified: false },
    { status: "Unknown" },
    { status: "Prepared" },
    { jobId: "missing" },
    { demo: true },
  ])
    assert.throws(() => commit(appList, patch));
  assert.equal(a.status, "Confirmation pending");
});
test("reviewed outcomes do not persist raw mail, replace answers, or alter file metadata", () => {
  const [next, other] = commit();
  assert.equal(next.status, "Interview");
  assert.equal(next.timeline.length, 2);
  for (const k of ["date", "blob", "answers", "a", "b", "text", "choice"])
    assert.equal(next[k], a[k]);
  assert.equal(other, b);
  assert.doesNotMatch(
    JSON.stringify(next),
    /example.test|choose a time slot|Interview invitation/,
  );
  assert.equal(next.timeline[1].mailDate, date);
  assert.equal(next.timeline[1].date, date + 3600000);
});
test("preserve existing application date and confirmation", () => {
  const original = {
    ...a,
    applied: date - 3600000,
    status: "Applied",
    confirmation: "Candidate confirmed",
  };
  const [next] = commit([original]);
  assert.equal(next.applied, original.applied);
  assert.equal(next.confirmation, original.confirmation);
});
test("duplicate message ID cannot apply twice or move to another role, undo restores prior state", async () => {
  const apps = commit();
  const copy = await suggest(
    { ...mail, messageId: "mail@example.test", source: "Imported email" },
    appList,
  );
  assert(recorded(apps, copy.key));
  assert.throws(() => commit(apps, { message: copy, jobId: "test2" }));
  const undone = undoMail(apps[0]);
  assert.equal(undone.status, a.status);
  assert(!undone.applied);
  assert(!recorded([undone], copy.key));
  assert.equal(undone.timeline.length, 3);
  assert.throws(() => undoMail(undone));
});
test("block stale dates, regressive messages, closed roles and future messages", () => {
  for (const t of [NaN, 0, date + 86400000, a.date - 3600000])
    assert(invalidUpdate(a, { ...m, date: t }, "Applied", date));
  const next = commit()[0];
  assert(
    invalidUpdate(next, { ...m, key: "other", date: date - 1 }, "Offer", date),
  );
  assert(invalidUpdate(next, { ...m, key: "other" }, "Applied", date));
  assert(
    invalidUpdate(
      { ...next, status: "Withdrawn" },
      { ...m, key: "other" },
      "Interview",
      date,
    ),
  );
});
test("read local multipart Gmail file and ignore attachments", async () => {
  const raw = [
    "From: Acme <careers@acme.test>",
    "Message-ID: <mail@example.test>",
    "Date: Sat, 26 Dec 2026 06:00:00 +0000",
    "Subject: =?UTF-8?Q?Interview_invitation_=C2=B7_Backend_Engineer?=",
    "MIME-Version: 1.0",
    "Content-Type: multipart/mixed; boundary=x",
    "",
    "--x",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Hello",
    "--x",
    'Content-Type: text/plain; name="letter.txt"',
    'Content-Disposition: attachment; filename="letter.txt"',
    "",
    "Rejected application",
    "--x--",
    "",
  ].join("\r\n");
  const x = await parseEmail(new File([raw], "application.eml"));
  assert.equal(x.date, date);
  assert(!x.text.includes("Rejected"));
  const p = await suggest(x, appList);
  assert.equal(p.selected, a.job.id);
  assert.equal(p.status, "Interview");
  assert.equal(p.key, m.key);
  await assert.rejects(parseEmail(new File([raw], "a.txt")));
  await assert.rejects(parseEmail(new File(["bad"], "a.eml")));
  await assert.rejects(parseEmail({ name: "large.eml", size: 5242881 }));
});
test("query is bounded, employer terms cannot inject Gmail operators", () => {
  assert.match(gmailQuery(appList), /newer_than:90d/);
  assert(
    !gmailQuery([{ job: { company: 'Acme" OR in:trash "X' } }]).includes(
      "OR in:trash",
    ),
  );
  assert(!validClient("client-secret"));
  assert(validClient("123456789-abcdef123.apps.googleusercontent.com"));
});
const signal = new AbortController().signal;
test("Gmail sync uses solely read-only bounded requests and restricted metadata", async () => {
  const calls = [];
  const data = await readGmail("mock", appList, signal, async (url, opts) => {
    const u = new URL(url);
    assert.equal(u.origin, "https://gmail.googleapis.com");
    assert.equal(opts.method, "GET");
    assert(!opts.body);
    assert(!url.includes("mock"));
    assert.equal(opts.redirect, "error");
    calls.push(u);
    if (calls.length === 1)
      return Response.json({ messages: [{ id: "abc123" }, { id: "abc123" }] });
    assert.equal(u.searchParams.get("format"), "metadata");
    assert.deepEqual(u.searchParams.getAll("metadataHeaders"), [
      "From",
      "Subject",
      "Message-ID",
      "Date",
    ]);
    return Response.json({
      id: "abc123",
      internalDate: String(date),
      payload: {
        headers: [
          { name: "Subject", value: mail.subject },
          { name: "Message-ID", value: mail.messageId },
        ],
      },
    });
  });
  assert.equal(calls.length, 2);
  assert.equal(data.rows.length, 1);
  assert.equal((await suggest(data.rows[0], appList)).key, m.key);
});
test("Gmail authorization errors and malformed reads never masquerade as success", async () => {
  for (const code of [401, 403, 429, 502])
    await assert.rejects(
      readGmail(
        "mock",
        appList,
        signal,
        async () => new Response("", { status: code }),
      ),
    );
  await assert.rejects(
    readGmail("mock", appList, signal, async () =>
      Response.json({ messages: [{ id: "../x" }] }),
    ),
  );
  await assert.rejects(
    readGmail("mock", appList, signal, async () => Response.json({})),
  );
  const empty = await readGmail("mock", appList, signal, async () =>
    Response.json({ resultSizeEstimate: 0 }),
  );
  assert.equal(empty.rows.length, 0);
});
test("negative and conditional offers aren't treated as offer letters", () => {
  assert.equal(
    classify("If you receive an offer letter", "please contact us"),
    "",
  );
  assert.equal(classify("Application not submitted"), "");
});
test("user-entered date survives a later email and is reversible", () => {
  const next = commit()[0];
  assert.equal(next.submissionTimeEntered, true);
  assert.equal(next.applied, input.submittedAt);
  assert(!undoMail(next).submissionTimeEntered);
});
test("Gmail results are capped and explicitly marked as partial", async () => {
  const rows = await readGmail("mock", appList, signal, async (url) => {
    const u = new URL(url);
    if (u.searchParams.has("q"))
      return Response.json({
        messages: [{ id: "abc" }],
        nextPageToken: "more",
      });
    return Response.json({
      id: "abc",
      internalDate: String(date),
      payload: { headers: [{ name: "Subject", value: mail.subject }] },
    });
  });
  assert.equal(rows.limited, true);
});
test("an email can be reviewed again after mistaken classification is undone", () => {
  const [next] = commit();
  const undone = undoMail(next, date + 2000000);
  assert.equal(commit([undone, b])[0].status, "Interview");
});
test("connection requests Gmail read-only access, refuses missing consent, and does not reuse scopes", async () => {
  const { authorize } = await import("../app/mail-input.mjs");
  const id = "123456789-testabc.apps.googleusercontent.com";
  let consent = false;
  const prior = globalThis.google;
  try {
    globalThis.google = {
      accounts: {
        oauth2: {
          initTokenClient(opts) {
            assert.equal(
              opts.scope,
              "https://www.googleapis.com/auth/gmail.readonly",
            );
            assert.equal(opts.include_granted_scopes, false);
            assert.equal(opts.client_id, id);
            return {
              requestAccessToken() {
                opts.callback({ access_token: "mock-access" });
              },
            };
          },
          hasGrantedAllScopes() {
            return consent;
          },
        },
      },
    };
    await assert.rejects(authorize("not-an-id"));
    await assert.rejects(authorize(id), /not granted/);
    consent = true;
    assert.equal(await authorize(id), "mock-access");
  } finally {
    if (prior === undefined) delete globalThis.google;
    else globalThis.google = prior;
  }
});
test("messages without invite evidence never claim a tracked status on their own", async () => {
  const unknown = await suggest(
    { ...mail, subject: "Update", text: "We will be in touch." },
    appList,
  );
  assert.equal(unknown.selected, "");
  assert.equal(unknown.status, "");
  assert.throws(() =>
    commit(appList, { message: unknown, status: unknown.status }),
  );
});

test("postponements, waived tests and superseded offers do not imply an outcome", () => {
  for (const message of [
    "We regret to inform you that your interview has been postponed until next week.",
    "Your interview is not yet scheduled.",
    "Please ignore the previous offer letter.",
    "The online assessment is not required for this role.",
    "Your online assessment has been waived.",
  ]) assert.equal(classify(message), "", message);
});
test("an interview message cannot supply the missing application date", () => {
  assert.throws(() => commit(appList, { submittedAt: undefined }), /submission time/);
  assert.equal(commit()[0].applied, date - 600000);
});

test("failed metadata reads cancel the other Gmail workers before fetching more messages", async () => {
  let reads = 0, cancelled = 0;
  const request = async (url, { signal }) => {
    if (new URL(url).searchParams.has("q"))
      return Response.json({ messages: Array.from({ length: 12 }, (_, id) => ({ id: String(id) })) });
    reads++;
    if (reads === 1) return new Response("", { status: 403 });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(Response.json({ id: "late", payload: { headers: [] } })), 100);
      signal.addEventListener("abort", () => {
        cancelled++;
        clearTimeout(timer);
        reject(signal.reason);
      }, { once: true });
    });
  };
  await assert.rejects(readGmail("mock", appList, signal, request), /denied/);
  assert.equal(reads, 3);
  assert.equal(cancelled, 2);
});

test("cancelling a scan discards results even if a pending response ignores cancellation", async () => {
  const controller = new AbortController();
  await assert.rejects(readGmail("mock", appList, controller.signal, async () => {
    controller.abort();
    return Response.json({ resultSizeEstimate: 0 });
  }), { name: "AbortError" });
});
