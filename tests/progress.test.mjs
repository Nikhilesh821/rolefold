import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKey, shiftDay, sampleProgress, summary, planning, reminder, canPlan } from "../app/progress.mjs";

const day = 86400000;
const now = Date.parse("2026-12-27T18:31:00Z");
const make = (status, age = 2, timeline = []) => ({
  status, applied: now - day * age, timeline,
});

test("no denominator renders an undefined rate, with no effect from unverified records", () => {
  const rows = ["Prepared", "Confirmation pending", "Submission failed"].map((s) => make(s));
  rows.push({ status: "Applied" }, make("Interview", -1));
  assert.deepEqual(summary(rows, 0, now), {
    total: 0, responses: 0, interviewed: 0, interviewing: 0, offers: 0, rate: null,
  });
  assert.equal(planning(rows, now).queue.length, 0);
});

test("one application counts at most once even with multiple interviews, offers and status changes", () => {
  const rows = [
    make("Offer", 2, ["Interview", "Interview", "Offer"].map((status) => ({ status }))),
    make("Interview"), make("Applied"), make("Rejected", 3, [{ status: "Interview" }]),
    make("Withdrawn"), make("Assessment"),
  ];
  assert.deepEqual(summary(rows, 0, now), {
    total: 6, responses: 4, interviewed: 3, interviewing: 1, offers: 1, rate: 67,
  });
});

test("reverted email and undo events cannot inflate numbers", () => {
  const app = make("Applied", 3, [
    { status: "Interview", reverted: true }, { status: "Offer", undo: true }, { status: "Applied" },
  ]);
  const data = summary([app], 0, now);
  assert.equal(data.rate, 0);
  assert.equal(data.interviewed + data.offers, 0);
});

test("the date filter is inclusive of today in IST, even around midnight", () => {
  assert.equal(dayKey(now), "2026-12-28");
  assert.equal(dayKey(now - 120000), "2026-12-27");
  const rows = [0, 29, 30, 89, 90].map((age) => make("Applied", age));
  assert.equal(summary(rows, 30, now).total, 2);
  assert.equal(summary(rows, 90, now).total, 4);
  assert.equal(summary(rows, 0, now).total, 5);
  assert.equal(shiftDay("2024-02-28", 1), "2024-02-29");
});

test("suggestions appear after seven days and are ordered by date including year boundaries", () => {
  const { queue, due } = planning([make("Applied", 1), make("Applied", 7), make("Applied", 8)], now);
  assert.equal(due, 2);
  assert.deepEqual(queue.map((r) => r.task.date), ["2026-12-27", "2026-12-28", "2027-01-03"]);
});

test("manual reminders can be cleared, completed or replaced and never leak to a new stage", () => {
  const a = { ...make("Applied", 30), plan: { followUp: { stage: "Applied", date: "" } } };
  assert.equal(planning([a], now).queue.length, 0);
  a.plan.followUp.date = "2026-12-30";
  assert.equal(reminder(a).date, "2026-12-30");
  assert.equal(planning([a], now).due, 0);
  a.plan.followUp.done = true;
  assert.equal(planning([a], now).queue.length, 0);
  a.plan.followUp.done = false;
  a.status = "Interview";
  assert.equal(reminder(a), null);
  for (const status of ["Withdrawn", "Rejected", "Offer", "Confirmation pending"]) {
    const closed = { ...a, status };
    assert.equal(canPlan(closed), false);
    assert.equal(reminder(closed), null);
  }
});

test("only active interviews appear with completed count and earliest outstanding round", () => {
  const a = { ...make("Interview"), plan: { rounds: [
    { date: "2026-12-29" }, { date: "2026-12-27", done: true }, { date: "2026-12-28" },
  ] } };
  const rows = [a, make("Rejected"), make("Interview")];
  const before = structuredClone(rows);
  const result = planning(rows, now);
  assert.equal(result.interviews.length, 2);
  assert.equal(result.interviews[0].next.date, "2026-12-28");
  assert.equal(result.interviews[0].completed, 1);
  assert.deepEqual(rows, before);
});

test("the example is fictional, separate from real records and varies with period", () => {
  const rows = sampleProgress(now);
  assert.equal(summary(rows, 0, now).rate, 50);
  assert.equal(summary(rows, 30, now).rate, 43);
  assert.equal(planning(rows, now).due, 2);
  assert.equal(rows.every((row) => row.job.id.startsWith("example-")), true);
});

test("a future confirmation cannot create a dashboard task or inflate metrics", () => {
  const rows = [make("Interview", -1), make("Applied", -1)];
  assert.equal(summary(rows, 0, now).total, 0);
  assert.equal(planning(rows, now).interviews.length, 0);
  assert.equal(planning(rows, now).queue.length, 0);
});
