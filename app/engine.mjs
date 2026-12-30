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
// Profile grades are on a ten-point scale. Never silently rescale another system.
function gradeOnTen(text) {
  const grade = text.match(/\b(?:cgpa|cpi)[\s:=-]*(10(?:\.0+)?|\d(?:\.\d+)?)\b\s*(?:(?:\/|out of)\s*(\d+(?:\.\d+)?)|(%))?/i);
  if (!grade || grade[3] || (grade[2] && Number(grade[2]) !== 10)) return "";
  return grade[1];
}

export function extract(s) {
  const email = s.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0] || "";
  const phone = s.match(/(?:\+91[ -]?)?\b[6-9](?:[ -]?\d){9}\b/)?.[0] || "";
  const evidence = resumeEvidence(s);
  return {
    base: s,
    verified: s,
    email,
    phone,
    name: s.split("\n")[0].split(/[|•@]/)[0].slice(0, 65).trim(),
    skills: tags(s).filter((key) => evidence.has(key)).join(", "),
    gpa: gradeOnTen(s),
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
const uncertain = /\b(?:no|not|without|never|inexperienced|lack(?:s|ing)?|unfamiliar|none|haven['’]t|didn['’]t|don['’]t|studying|yet to|intend to|planning to|would like to|hoping to|aiming to|wish to|eager to|want to|will (?:use|study|explore)|beginning to learn|(?:want|plan|hope|intend|aim)(?:s|ning)? to (?:learn|study|use)|interested in|next semester|not yet|will learn|aspiring to|team (?:used|uses))\b|\blearning\b(?!\s+(?:model|algorithm|system|pipeline)s?\b)/i;
const noExperience = /(?<![\d.])\b(?:zero|0(?:\.0+)?)\s+(?:years?|months?|yrs?|practical|professional|hands[- ]on)\b|(?<![\d.])\b(?:zero|0(?:\.0+)?)\s+(?:(?:years?|months?|yrs?)\s+(?:of\s+)?)?(?:hands[- ]on\s+)?experience\b|\bexperience\s*[:=-]?\s*(?:zero|0(?:\.0+)?)(?!\.\d)\s*(?:years?|months?|yrs?)?\b/i;
const indirect = /\bwish\s*list\b|\b(?:my |our )?(?:colleagues?|teammates?|coworkers?) (?:used|use|uses|built|developed|managed|deployed)\b/i;

export function supports(line, key) {
  const value = line.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+/gi, " ");
  return value.split(/[.;!?]\s+/).some((part) =>
    has(part, key) && (norm(key) !== "go" || goSkill(part)) &&
    !noExperience.test(part) && !indirect.test(part) &&
    !uncertain.test(part.replace(/\b(?:machine|deep|reinforcement) learning\b/gi, "ML")),
  );
}

// A list under a learning goal or a denial is not a list of qualifications.
export const sectionTitle = (line) =>
  /^(?:(?:professional|technical|relevant|selected|work|personal|key|academic|core) )?(?:summary|profile|objective|education|projects?|experience|internships?|skills?|certifications?|achievements?|awards|activities|publications|interests|languages|extracurriculars)\s*:?$/i.test(line.trim());

export function resumeEvidence(text) {
  const evidence = new Map();
  let ignore = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (sectionTitle(line) || /^(?:skills|languages|stack):/i.test(line)) ignore = false;
    if (/(?:^|\s)(?:learning goals|interested in|no knowledge of|no experience (?:in|using)|unfamiliar with|skills to learn|currently learning|future plans|no experience with|technologies to learn|tools to explore|want to learn)\s*:?$/i.test(line)) {
      ignore = true;
    }
    if (ignore) continue;
    for (const key of tags(line)) {
      if (!evidence.has(key) && supports(line, key)) evidence.set(key, line);
    }
  }
  return evidence;
}

// A new file or full paste starts a new candidate unless both identity fields match.
// Never inherit an old file, inferred skills or dates from an unidentified candidate.
export function replaceResume(previous, text, file) {
  const next = extract(text);
  const same = next.email && norm(next.email) === norm(previous.email) &&
    next.name && norm(next.name) === norm(previous.name);
  return { ...(same ? previous : blank), ...next, file };
}
