const manual =
  /sponsor|authori[sz]|eligib|visa|work permit|citizen|gender|race\b|ethnic|disabil|veteran|consent|agree|acknowledge|declaration|confirm that|attest|certif(y|ication of)|privacy|signature|nationality|health|religio|criminal|passport|identity number|social security|aadhaar|pan card|date of birth|sexual|accommodation|background check|password|conflict of interest|marital|pronoun/i;
const standard = {
  first_name: "first",
  last_name: "last",
  email: "email",
  phone: "phone",
  resume: "resume",
  resume_text: "resume",
};
export function formSchema(data, clean = (x) => String(x || "")) {
  const out = [];
  const groups = [
    ...(data.questions || []),
    ...(data.location_questions || []),
  ];
  for (const [ix, q] of groups.entries()) {
    const label = clean(q.label) || "Question " + (ix + 1);
    const fields = (q.fields || []).filter((f) => f.type !== "input_hidden");
    if (!fields.length && q.fields?.length) continue;
    const f = fields[0] || {};
    const key = Object.hasOwn(standard, f.name) ? standard[f.name] : "";
    const opts = (f.values || [])
      .map((o) => ({ value: String(o.value ?? ""), label: clean(o.label) }))
      .filter((o) => o.label);
    const kind =
      key === "resume"
        ? "resume"
        : manual.test(label) ||
            manual.test(clean(q.description || "")) ||
            f.type === "input_file" ||
            fields.length > 1
          ? "site"
          : f.type === "multi_value_multi_select" && opts.length
            ? "multi"
            : f.type === "multi_value_single_select" && opts.length
              ? "select"
              : f.type === "textarea"
                ? "long"
                : f.type === "input_text" || !f.type
                  ? "text"
                  : "site";
    out.push({
      id: "q" + ix + "-" + String(f.name || "field"),
      label,
      required: !!q.required,
      kind,
      opts,
      key,
      description: clean(q.description || "").slice(0, 2000),
    });
  }
  if (
    data.demographic_questions?.questions?.length ||
    data.compliance?.length ||
    data.data_compliance?.length
  )
    out.push({
      id: "site-disclosures",
      label: "Employer disclosures and consent",
      kind: "site",
      required: false,
      opts: [],
    });
  return out;
}
export function simpleForm(data) {
  if (!Array.isArray(data.questions) || !data.questions.length) return false;
  for (const name of [
    "location_questions",
    "demographic_questions",
    "compliance",
    "data_compliance",
    "education_questions",
    "employment_questions",
  ]) {
    const value = data[name];
    if (value && (typeof value !== "object" || Object.keys(value).length))
      return false;
  }
  return data.questions.every((q) => {
    if (!q?.label?.trim() || typeof q.required !== "boolean" ||
        manual.test(q.label) || manual.test(q.description || "") || (q.description || "").length > 2000)
      return false;
    const fields = q.fields || [];
    if (fields[0]?.name === "resume" && fields[0].type === "input_file")
      return (
        fields.length === 1 ||
        (fields.length === 2 &&
          fields[1].name === "resume_text" &&
          fields[1].type === "textarea")
      );
    return (
      fields.length === 1 &&
      [
        "input_text",
        "textarea",
        "multi_value_multi_select",
        "multi_value_single_select",
      ].includes(fields[0].type)
    );
  });
}
