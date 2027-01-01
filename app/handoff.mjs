import { gate } from "./matching.mjs";

export const unconfirmed = ["Prepared", "Confirmation pending", "Submission failed"];
export const confirmed = ["Applied", "Assessment", "Interview", "Offer", "Rejected", "Withdrawn"];
export const statuses = [...unconfirmed, ...confirmed];

export async function recheck(job, request = fetch) {
  const params = new URLSearchParams({ board: job.board, id: job.remoteId });
  const res = await request("/api/posting?" + params, { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Error("Posting unavailable. Refresh Jobs and check the employer site.");
  const fresh = await res.json();
  if (!fresh || fresh.closed || fresh.unavailable)
    throw Error("Posting unavailable. Refresh Jobs and check the employer site.");
  if (["id", "board", "remoteId", "company", "title", "city", "link", "description",
    "workplace", "employment", "summary", "reviewed", "updated", "published"]
    .some((key) => job[key] !== fresh[key])) {
    throw Error("Posting changed. Refresh Jobs and review the new requirements.");
  }
}

export function prepareApplication({ job, profile, comparison, choice, file, answers, approved, verifiedPosting = false }) {
  if (job.summary && !verifiedPosting) throw Error("Verify the original employer posting first.");
  const version = choice === "Original" ? comparison.original : comparison.tailored;
  if (!approved || !["Original", "Tailored"].includes(choice) || !file?.blob?.size ||
      file.text !== version.text || version.issues.length || version.superseded ||
      !answers["Full name"]?.trim() || answers.Email !== profile.email)
    throw Error("Check the answers and confirm a verified résumé.");
  if (!gate(profile, job, undefined, job.checks?.confirmed).pass)
    throw Error("Recheck eligibility and posting availability.");
  const date = Date.now();
  const ext = choice === "Original" && /\.pdf$/i.test(profile.file?.name) ? "pdf" : "docx";
  return {
    job, date, verifiedPosting, status: "Prepared", choice, filename: "resume." + ext,
    blob: file.blob, text: version.text, answers: { ...answers },
    a: comparison.original.score, b: comparison.tailored.score,
    timeline: [{ status: "Prepared", date, detail: "Approved for manual handoff" }],
  };
}

export function insertApplication(apps, entry) {
  if (apps.some(({job}) => job.id === entry.job.id || job.link === entry.job.link))
    throw Error("Already saved. Check Applications before applying again.");
  return [entry, ...apps];
}

export function changeOutcome(
  app,
  status,
  { attested = false, reference = "" } = {},
) {
  if (status === app.status || !statuses.includes(status) || status === "Prepared")
    throw Error("Invalid update.");
  const date = Date.now(),
    sent = confirmed.includes(status);
  if ((app.applied && !sent) || (sent && !app.applied && !attested))
    throw Error("Confirm submission first.");
  const confirmation =
    app.confirmation ||
    (sent ? "Candidate confirmed" : "");
  const detail = sent
    ? confirmation
    : status === "Confirmation pending"
      ? "Outcome unknown. Verify before taking any further action."
      : "Candidate reported a failed submission.";
  const note = reference.trim().slice(0, 200);
  return {
    ...app,
    status,
    confirmation,
    applied: app.applied || (sent ? date : undefined),
    reference: note || app.reference,
    timeline: [
      ...(app.timeline || [{ status: app.status, date: app.date }]),
      { status, date, detail, reference: note },
    ],
  };
}

export async function makePacket(app) {
  const Zip = (await import("jszip")).default,
    zip = new Zip();
  const filename = app.filename === "resume.pdf" ? "resume.pdf" : "resume.docx";
  zip.file(filename, await app.blob.arrayBuffer());
  zip.file(
    "answers.txt",
    [
      app.job.company + " · " + app.job.title,
      app.job.link || "Simulation",
      "Approved " + new Date(app.date).toISOString(),
      "Attachment · " + filename,
      "Complete any additional questions directly on the employer site.",
      ...Object.entries(app.answers).map(
        ([q, v]) =>
          q +
          "\n" +
          (v ||
            (app.onSite?.includes(q)
              ? "Complete on employer site"
              : "No answer supplied")),
      ),
    ].join("\n\n"),
  );
  return zip.generateAsync({ type: "blob", mimeType: "application/zip" });
}
