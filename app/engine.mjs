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
    .replace(/bangalore/g, "bengaluru")
    .replace(/gurgaon/g, "gurugram")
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
        value.includes(name.toLowerCase()) && pattern.test(value),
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

export function supports(line, key) {
  const value = line.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+/gi, " ");
  if (!has(value, key)) return false;
  return value.split(/[.;]\s+/).some((part) => {
    if (!has(part, key)) return false;
    const prefix = norm(part).split(norm(key))[0];
    return (
      !/\b(?:no|not|without|never|lack(?:ing)?|unfamiliar|plan to learn|interested in)\b/i.test(
        prefix,
      ) &&
      !/(?:^|[,•:*-]\s*|\b(?:currently|still|am)\s+)learning\s+(?:to use\s+)?$/i.test(
        prefix,
      )
    );
  });
}
