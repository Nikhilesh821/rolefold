// Calendar arithmetic uses the same IST reporting days as the job board.
const day = 86400000;
const offset = 330 * 60000;
export const dayKey = (time = Date.now()) =>
  new Date(time + offset).toISOString().slice(0, 10);
export const shiftDay = (key, n) =>
  new Date(Date.parse(key + "T00:00:00Z") + n * day).toISOString().slice(0, 10);

const replies = new Set(["Assessment", "Interview", "Offer", "Rejected"]);
const active = new Set(["Applied", "Assessment", "Interview"]);
const submitted = new Set([...active, "Offer", "Rejected", "Withdrawn"]);
const isConfirmed = (a) => Number.isFinite(a.applied) && a.applied > 0 && submitted.has(a.status);
export const canPlan = (a) => isConfirmed(a) && active.has(a.status);

export function summary(apps, days = 0, now = Date.now()) {
  const since = days ? shiftDay(dayKey(now), 1 - days) : "";
  const result = { total: 0, responses: 0, interviewed: 0, interviewing: 0, offers: 0 };
  for (const a of apps) {
    if (!isConfirmed(a) || a.applied > now || dayKey(a.applied) < since) continue;
    const history = (a.timeline || []).filter((e) => !e.reverted && !e.undo);
    const stages = new Set([a.status, ...history.map((e) => e.status)]);
    result.total++;
    if ([...stages].some((s) => replies.has(s))) result.responses++;
    if (stages.has("Interview")) result.interviewed++;
    if (a.status === "Interview") result.interviewing++;
    if (stages.has("Offer")) result.offers++;
  }
  result.rate = result.total ? Math.round(100 * result.responses / result.total) : null;
  return result;
}

// Custom reminders are scoped to the stage they were created for. A reviewed
// status change supersedes the old reminder. Undo restores the previous stage.
export function reminder(a) {
  if (!canPlan(a)) return null;
  const saved = a.plan?.followUp;
  if (saved?.stage === a.status) return saved;
  if (a.status !== "Applied") return null;
  return { stage: "Applied", date: shiftDay(dayKey(a.applied), 7), note: "", suggested: true };
}

export function planning(apps, now = Date.now()) {
  const today = dayKey(now);
  const queue = [], interviews = [];
  for (const app of apps) {
    if (!canPlan(app) || app.applied > now) continue;
    const task = reminder(app);
    if (task?.date && !task.done) queue.push({ app, task });
    if (app.status === "Interview") {
      const rounds = app.plan?.rounds || [];
      const next = rounds.filter((r) => !r.done).sort(byDate)[0];
      interviews.push({ app, next, completed: rounds.filter((r) => r.done).length });
    }
  }
  queue.sort((a, b) => byDate(a.task, b.task));
  interviews.sort((a, b) => (a.next?.date || "z").localeCompare(b.next?.date || "z"));
  return { today, interviews, queue, due: queue.filter((x) => x.task.date <= today).length };
}
const byDate = (a, b) => a.date.localeCompare(b.date);

export function sampleProgress(now) {
  const entries = [
    ["River Labs", "Backend Engineer", 12, "Interview"],
    ["Flux Studio", "ML Intern", 9, "Applied"],
    ["Lime Systems", "Software Engineer", 7, "Applied"],
    ["Cobalt Works", "Data Analyst", 4, "Assessment"],
    ["Atlas Grove", "Frontend Engineer", 20, "Offer"],
    ["Finch Digital", "Platform Engineer", 41, "Rejected"],
    ["Summit Code", "Software Intern", 3, "Applied"],
    ["Beacon Stack", "Cloud Engineer", 6, "Applied"],
  ];
  return entries.map(([company, title, age, status], i) => ({
    job: { id: "example-" + i, company, title }, applied: now - age * day, status,
    timeline: i === 4 ? [{ status: "Interview" }] : [],
    plan: i === 0 ? { rounds: [
      { title: "Phone screen", done: true, date: dayKey(now - 3 * day) },
      { title: "Technical interview", done: false, date: dayKey(now + 2 * day) },
    ] } : undefined,
  }));
}
