"use client";

import { useState } from "react";
import { Check, ChevronDown, UploadCloud } from "lucide-react";
import { replaceResume } from "./engine.mjs";
import { readFile } from "./files.mjs";

export function Select({ value, onChange, options, label }) {
  return (
    <span className="select">
      <select
        aria-label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      <ChevronDown size={16} />
    </span>
  );
}
export function Input({
  obj,
  set,
  k,
  label,
  type = "text",
  hint,
  required = false,
  rows,
  options,
  ...props
}) {
  const attr = {
    value: obj[k] ?? "",
    onChange: (e) => set({ ...obj, [k]: e.target.value }),
    placeholder: hint,
    required,
    ...props,
  };
  return (
    <label className={rows ? "whole" : ""}>
      {label}
      {options ? (
        <Select
          label={label}
          value={obj[k]}
          onChange={(v) => set({ ...obj, [k]: v })}
          options={options}
        />
      ) : rows ? (
        <textarea {...attr} rows={rows} />
      ) : (
        <input type={type} {...attr} />
      )}
    </label>
  );
}

export function Profile({ initial, saving, save, notify }) {
  const [p, set] = useState(initial);
  const [loading, load] = useState(false);
  const f = { obj: p, set };
  async function upload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    load(true);
    try {
      const text = await readFile(file);
      set((previous) => replaceResume(previous, text, file));
      notify("Check the extracted text and profile before saving.");
    } catch (err) {
      notify(err.message || "Could not read this file.");
    } finally {
      load(false);
    }
  }

  return (
    <>
      <div className="title"><h1>Profile</h1></div>
      <form
        className="profile"
        onSubmit={(e) => {
          e.preventDefault();
          if (saving || loading) return;
          if (p.verified.trim().length < 40)
            return notify("Add at least 40 characters of resume text.");
          const fresh = { ...p, base: p.base || p.verified };
          set(fresh);
          save(fresh);
        }}
      >
        <fieldset className="panel block" disabled={saving || loading}>
          <h2>Base resume</h2>
          <p className="sub">
            This profile is stored in this browser. Use a separate browser profile on a shared device. Replacing a résumé with a different name or email resets the candidate details and preferences.
          </p>
            <label className="drop">
              <UploadCloud />
              {loading ? "Reading file…" : p.file?.name || "Choose a resume"}
              <small>PDF or DOCX, up to 5 MB</small>
              <input
                disabled={loading}
                type="file"
                accept=".pdf,.docx"
                onChange={upload}
              />
            </label>
          <label>
            Verified resume text
            <textarea
              rows={14}
              value={p.verified}
              onPaste={(e) => {
                const field = e.currentTarget;
                if (field.selectionStart !== 0 || field.selectionEnd !== field.value.length) return;
                const text = e.clipboardData.getData("text/plain").trim();
                if (!text) return;
                e.preventDefault();
                set(replaceResume(p, text));
                notify("Check the extracted text and profile before saving.");
              }}
              onChange={(e) => set({ ...p, verified: e.target.value })}
              required
              placeholder="Paste your resume here"
            />
          </label>
          {p.base && (
            <details>
              <summary>View original benchmark</summary>
              <pre>{p.base}</pre>
              {!p.file && (
                <button
                  type="button"
                  className="outline"
                  onClick={() => set({ ...p, base: p.verified })}
                >
                  Use edited text as new benchmark
                </button>
              )}
            </details>
          )}
          <Input
            {...f}
            k="skills"
            label="Confirmed skills, separated by commas"
            rows={3}
            hint="Python, SQL, Git"
          />
          <small>
            Review extracted skills. Clarify negative or ambiguous mentions in the résumé before relying on them.
          </small>
        </fieldset>
        <fieldset className="panel block" disabled={saving || loading}>
          <h2>Candidate details</h2>
          <div className="fields">
            <Input {...f} k="name" label="Full name" required />
            <Input {...f} k="email" label="Email" type="email" required />
            <Input {...f} k="phone" label="Phone" />
            <Input {...f} k="degree" label="Degree" hint="B.Tech" />
            <Input
              {...f}
              k="year"
              label="Graduation year"
              type="number"
              min="1950"
              max="2050"
            />
            <Input
              {...f}
              k="gpa"
              label="CGPA out of 10"
              type="number"
              step=".01"
              min="0"
              max="10"
            />
            <Input
              {...f}
              k="exp"
              label="Experience in years"
              type="number"
              min="0"
              step=".1"
              hint="0 for fresher"
            />
            <Input {...f} k="start" type="date" label="Available from" />
          </div>
          <h2>Preferences</h2>
          <Input
            {...f}
            k="roles"
            label="Job title keywords"
            hint="Engineer, developer, intern"
          />
          <Input
            {...f}
            k="cities"
            label="Cities in preference order"
            hint="Bengaluru, Hyderabad, Pune"
          />
          <label className="check">
            <input
              type="checkbox"
              checked={p.strict}
              onChange={() => set({ ...p, strict: !p.strict })}
            />
            Only these locations
          </label>
          <div className="fields">
            <Input
              {...f}
              k="mode"
              label="Work mode"
              options={["Any", "Hybrid", "Remote", "On-site"]}
            />
            {[
              ["pay", "Min. CTC (₹ LPA)"],
              ["fixed", "Min. fixed (₹ LPA)"],
              ["stipend", "Min. stipend (₹/mo)"],
            ].map(([k, label]) => (
              <Input
                key={k}
                {...f}
                k={k}
                label={label}
                type="number"
                min={0}
                step=".01"
              />
            ))}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={p.unlisted}
              onChange={() => set({ ...p, unlisted: !p.unlisted })}
            />
            Allow undisclosed compensation
          </label>
          <button className="primary" disabled={loading}>
            <Check />
            Verify and save
          </button>
          <button type="button" className="outline" onClick={() => {
            if (window.confirm("Clear the saved profile, résumé, applications, packets and unsaved edits in this browser? Job bookmarks will remain.")) save(null);
          }}>Clear local profile</button>
        </fieldset>
      </form>
    </>
  );
}
