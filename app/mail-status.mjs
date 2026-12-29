// Only a reviewed match can change a tracked application. Message text is transient.
import { confirmed } from "./handoff.mjs";
const compact = (s) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
const words = (s) =>
  compact(
    String(s ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}+#]+/gu, " "),
  );
const includes = (s, t) => !!t && (" " + s + " ").includes(" " + t + " ");
export function freshText(text) {
  return String(text ?? "")
    .slice(0, 12000)
    .split(
      /(?:^|\n)\s*(?:>+|On .{1,200} wrote:|[- ]{2,}(?:Original Message|Forwarded message)|From:\s.+@)/im,
    )[0]
    .slice(0, 4500);
}

const rules = [
  [
    "Rejected",
    /\b(?:unfortunately.{0,100}(?:cannot|unable|will not|won't|not be)|(?:not|no longer) (?:be )?(?:moving|progressing|proceeding|going) (?:ahead|forward|further)|decided (?:not to (?:move|proceed|progress|advance)|to (?:move forward|proceed) with (?:another|other))|(?:application|candidacy).{0,45}(?:unsuccessful|not selected|declined|rejected)|you (?:have |were |are )?not (?:been )?(?:selected|shortlisted)|regret to inform you)\b/i,
  ],
  [
    "Withdrawn",
    /\b(?:application (?:has been |was |is )?withdrawn|withdrawal (?:of your application|confirmed)|you (?:have )?withdrew your application)\b/i,
  ],
  [
    "Offer",
    /\b(?:offer (?:letter|of employment)|job offer for|(?:pleased|delighted|excited) to offer you|we (?:are )?offering you (?:the|a) (?:role|position)|employment offer)\b/i,
  ],
  [
    "Interview",
    /\b(?:interview (?:invitation|scheduled|confirmation|confirmed|details|availability|request|with|for|round)|invitation to (?:an? )?interview|(?:schedule|arrange|confirm|invite|inviting|book|select).{0,60}(?:interview|phone screen|technical round)|(?:upcoming|your|technical|final|onsite) interview|phone screen with)\b/i,
  ],
  [
    "Assessment",
    /\b(?:(?:coding|online|technical|skills?|take.home|hacker(?:rank|earth)) (?:test|assessment|challenge|exercise)|assessment (?:invitation|link|for|from|deadline)|(?:complete|take|invited to).{0,40}assessment)\b/i,
  ],
  [
    "Applied",
    /\b(?:thank(?:s| you) for (?:applying|(?:submitting )?your application)|(?:we|team) (?:have |has )?(?:successfully )?received your application|application (?:has been |was |is )?(?:successfully )?(?:received|submitted)|application confirmation|receipt of your application)\b/i,
  ],
];
export function classify(subject, body = "") {
  const t = compact((subject || "") + " " + freshText(body))
    .replace(/[’‘]/g, "'")
    .replace(/we've/gi, "we have");
  if (
    /\b(?:job alert|jobs? (?:for you|recommendations?)|application (?:is |was |has )?(?:incomplete|not received|not been received|not submitted|not been submitted)|(?:if|when) you (?:receive|accept) (?:an? |your )?offer|(?:will not|cannot|unable to|won't) (?:be )?(?:extend|make|send) (?:an? )?offer|no (?:job )?offer|complete your application|finish applying|interview (?:tips|prep|cancelled|canceled)|offer (?:rescinded|withdrawn)|(?:interview|assessment) (?:has been |is )?(?:cancelled|canceled)|(?:if|should) (?:you|we) (?:are |be )?selected)\b/i.test(
      t,
    )
  )
    return "";
  // A changed plan is not proof that the originally mentioned stage occurred.
  if (/\b(?:postponed|reschedul(?:e|ed|ing)|not (?:yet )?scheduled|unscheduled|waived|not required|no longer required|ignore (?:the |our |my )?(?:previous |prior )?(?:offer|interview|assessment)|disregard|has not been scheduled|not been scheduled)\b/i.test(t)) return "";
  const hits = rules.filter(([, r]) => r.test(t)).map(([s]) => s);
  if (hits.includes("Rejected") || hits.includes("Withdrawn"))
    return hits.includes("Offer") ? "" : hits[0];
  if (hits.includes("Offer")) return "Offer";
  const specific = hits.filter((x) => x !== "Applied");
  if (specific.length > 1) return "";
  return hits[0] || "";
}
export function matchApps(message, apps) {
  const sender = words(message.from),
    search = words((message.subject || "") + " " + freshText(message.text)),
    options = [];
  for (const a of apps) {
    const j = a.job,
      company = words(j.company),
      role = words(j.title);
    const employer = includes(search, company) || includes(sender, company);
    const title = includes(search, role);
    const id = String(j.remoteId || "");
    const reference = id.length >= 4 && includes(search, words(id));
    if (!employer && !reference) continue;
    const score = (reference ? 8 : 0) + (employer ? 4 : 0) + (title ? 2 : 0);
    options.push({
      id: j.id,
      score,
      eligible: employer && (reference || title),
      reason: [reference && "job ID", employer && "company", title && "role"]
        .filter(Boolean)
        .join(" + "),
    });
  }
  options.sort((a, b) => b.score - a.score);
  const best = options[0];
  return {
    options,
    selected: best?.eligible && best.score !== options[1]?.score ? best.id : "",
  };
}
async function fingerprint(s) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(s),
  );
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function suggest(m, apps) {
  const date = Number(m.date) || 0;
  const subject = compact(m.subject).slice(0, 350),
    from = compact(m.from).slice(0, 240),
    text = freshText(m.text);
  const key = await fingerprint(
    m.messageId?.trim().replace(/^<|>$/g, "") ||
      m.id ||
      [from, subject, date, text].join("\n"),
  );
  const { selected, options } = matchApps({ subject, from, text }, apps);
  return {
    key,
    subject,
    from,
    date,
    source: m.source,
    excerpt: compact(text).slice(0, 300),
    status: classify(subject, text),
    selected,
    options,
  };
}
export function recorded(apps, key) {
  return apps.some((a) =>
    a.timeline?.some((e) => !e.reverted && e.mailKey === key),
  );
}
export function invalidUpdate(a, m, status, now = Date.now()) {
  if (!a) return "Choose the correct application.";
  if (!confirmed.includes(status))
    return "Choose the status stated in the email.";
  if (!m.date || !Number.isFinite(m.date) || m.date > now + 300000)
    return "Check the email date before updating.";
  if (m.date < a.date - 300000)
    return "This email predates the prepared application.";
  if (a.timeline?.some((e) => !e.reverted && e.mailKey === m.key))
    return "Already reviewed.";
  if (a.timeline?.some((e) => !e.reverted && e.mailDate > m.date))
    return "A newer email is already recorded.";
  if (
    a.applied &&
    ["Rejected", "Withdrawn"].includes(a.status) &&
    status !== a.status
  )
    return "This application is closed. Reopen it manually if needed.";
  if (a.applied && confirmed.indexOf(status) < confirmed.indexOf(a.status))
    return "An earlier stage cannot replace the current status.";
  const last = a.timeline?.findLast((e) => !e.reverted && !e.undo);
  if (
    a.applied &&
    status !== a.status &&
    m.date < (last?.date || a.applied) - 300000 &&
    !last?.mailDate
  )
    return "This email predates the latest manual update.";
  return "";
}
export function recordMail(
  apps,
  { message, jobId, status, verified, submittedAt, demo = false },
  now = Date.now(),
) {
  if (!verified || !message?.key)
    throw Error("Confirm the email, job and outcome first.");
  if (recorded(apps, message.key))
    throw Error("This message has already been recorded.");
  if (
    !["Gmail", "Imported email", "Pasted email", "Demo email"].includes(
      message.source,
    ) ||
    demo !== (message.source === "Demo email")
  )
    throw Error("Check the selected workspace.");
  const a = apps.find((x) => x.job.id === jobId);
  const reason = invalidUpdate(a, message, status, now);
  if (reason) throw Error(reason);
  if (!a.applied && (!Number.isFinite(submittedAt) || submittedAt < a.date - 300000 ||
      submittedAt > Math.min(message.date, now))) {
    throw Error("Confirm the actual submission time before recording this message.");
  }
  const source = message.source;
  const event = {
    status,
    date: now,
    previous: {
      status: a.status,
      applied: a.applied,
      confirmation: a.confirmation,
      submissionTimeEntered: a.submissionTimeEntered,
    },
    mailKey: message.key,
    mailDate: message.date,
    mailSource: source,
    detail: source + " · " + (demo ? "Sample only" : "Reviewed by candidate"),
  };
  const history = a.timeline || [
    { status: a.status, date: a.applied || a.date },
  ];
  const changed = {
    ...a,
    status,
    applied: a.applied || submittedAt,
    submissionTimeEntered: a.applied ? a.submissionTimeEntered : true,
    confirmation:
      a.confirmation ||
      (demo ? "Sample only" : source + " reviewed by candidate"),
    timeline: [...history, event],
  };
  return apps.map((x) => (x === a ? changed : x));
}

export function undoMail(app, now = Date.now()) {
  const last = app.timeline?.at(-1);
  if (!last?.mailKey || !last.previous || last.reverted)
    throw Error("Only the latest email update can be undone.");
  return {
    ...app,
    ...last.previous,
    timeline: [
      ...app.timeline.slice(0, -1),
      { ...last, reverted: true },
      {
        status: last.previous.status,
        date: now,
        undo: true,
        detail: "Email update undone by candidate",
      },
    ],
  };
}
