export const blank = {
  name: "",
  email: "",
  phone: "",
  base: "",
  verified: "",
  year: "",
  exp: "",
  gpa: "",
  degree: "",
  start: "",
  skills: "",
  roles: "",
  cities: "",
  strict: false,
  mode: "Any",
  pay: "",
  fixed: "",
  stipend: "",
  unlisted: true,
};
export const list = (s) =>
  String(s || "")
    .split(/[,;\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
export const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/\bbangalore\b/g, "bengaluru")
    .replace(/\bgurgaon\b/g, "gurugram")
    .replace(/\s+/g, " ")
    .trim();
export const has = (s, t) =>
  (" " + norm(s) + " ").includes(" " + norm(t) + " ") ||
  new RegExp(
    "(^|[^a-z0-9+#])" +
      norm(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
      "(?=$|[^a-z0-9+#])",
    "i",
  ).test(norm(s));
const tech =
  "Node.js,React,TypeScript,JavaScript,Python,Java,C++,Kotlin,Go,SQL,NoSQL,PostgreSQL,MySQL,MongoDB,Redis,Git,Next.js,Fastify,Express,REST APIs,API design,Docker,Kubernetes,AWS,GCP,Azure,CI/CD,Testing,HTML,CSS,Tailwind CSS,Microservices,Linux,Machine learning,Data structures,Algorithms,Data science,Data analysis,Spring Boot,Rust,Ruby,Angular,Vue,GraphQL,Flask,Django,Swift,Android,Excel,Power BI,Tableau,Spark,Scala,Distributed systems,Unit tests,Backend,Frontend,Debugging";
// Normalize each description once, across all known skills.
const terms = list(tech).map((name) => [
  name,
  new RegExp(
    "(^|[^a-z0-9+#])" +
      norm(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
      "(?=$|[^a-z0-9+#])",
  ),
]);
export function tags(text) {
  const value = norm(text);
  return terms
    .filter(
      ([name, pattern]) =>
        value.includes(name.toLowerCase()) && pattern.test(value) &&
        (name !== "Go" || goSkill(text)),
    )
    .map(([name]) => name);
}
export function extract(s) {
  const email = s.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0] || "";
  const phone = s.match(/(?:\+91[ -]?)?\b[6-9](?:[ -]?\d){9}\b/)?.[0] || "";
  return {
    base: s,
    verified: s,
    email,
    phone,
    name: s.split("\n")[0].split(/[|•@]/)[0].slice(0, 65).trim(),
    skills: tags(s).filter((k) => s.split("\n").some((line) => supports(line, k))).join(", "),
    gpa: s.match(/(?:cgpa|cpi)[\s:=\-]*(\d(?:\.\d+)?|10)\b/i)?.[1] || "",
    degree:
      s.match(/\b(?:B\.?\s?Tech|M\.?\s?Tech|B\.E\.|MCA|BCA|B\.Sc)\b/i)?.[0] ||
      "",
  };
}

// "Go" is also a common verb. Only credit a skill list or programming context.
function goSkill(text) {
  return /(?:^|[,;|•]|\b(?:skills|languages|stack)\s*:)\s*go\s*(?=$|[,;|•.])|\b(?:written in|built with|using|programming in|developed in)\s+go\b|\bgo\s+(?:developer|programming|language|engineer|services|microservices)\b/im.test(text);
}

// Do not let a keyword in a goal, denial or team-only claim become personal evidence.
// Ambiguous sentences can be clarified in the verified text before saving.
const uncertain = /\b(?:no|not|without|never|lack(?:s|ing)?|unfamiliar|none|haven['’]t|didn['’]t|don['’]t|studying|beginning to learn|(?:want|plan|hope|intend|aim)(?:s|ning)? to (?:learn|study|use)|interested in|next semester|not yet|will learn|aspiring to|team (?:used|uses))\b|\blearning\b(?!\s+(?:model|algorithm|system|pipeline)s?\b)/i;
export function supports(line, key) {
  const value = line.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+/gi, " ");
  return value.split(/[.;!?]\s+/).some((part) =>
    has(part, key) && (norm(key) !== "go" || goSkill(part)) &&
    !uncertain.test(part.replace(/\b(?:machine|deep|reinforcement) learning\b/gi, "ML")),
  );
}

// A new file or full paste starts a new candidate unless both identity fields match.
// Never inherit an old file, inferred skills or dates from an unidentified candidate.
export function replaceResume(previous, text, file) {
  const next = extract(text);
  const same = next.email && norm(next.email) === norm(previous.email) &&
    next.name && norm(next.name) === norm(previous.name);
  return { ...(same ? previous : blank), ...next, file };
}
