import Link from "next/link";

export const labels = { eligible: "Eligible", review: "Needs review", excluded: "Excluded" };

export function Eligibility({ job, onConfirm }) {
  const { checks, coverage, status } = job;
  const { yes, fail, missing, review, canConfirm, confirmed } = checks;
  return (
    <section className="eligibility" aria-label="Eligibility checks">
      <strong className={"status " + status}>{labels[status]}</strong>
      {yes.length > 0 && <p>Meets {yes.join(" · ")}</p>}
      {fail.length > 0 && <p>Doesn’t match your profile or preferences — {fail.join(" · ")}</p>}
      {missing.length > 0 && <p>Add or verify in your <Link href="/profile">profile</Link> — {missing.join(" · ")}</p>}
      {!!review.length && !fail.length && (
        <p>{confirmed ? "You checked " : "Check the posting for "}{review.join(", ")}.</p>
      )}
      {coverage.score === null ? <small>No recognized skills to compare.</small> : (
        <details>
          <summary>{coverage.score}% résumé coverage · {coverage.count} of {coverage.evidence.length} skills</summary>
          <small>Mentions in your verified text, including optional skills. This score does not determine eligibility.</small>
          <dl>
            {coverage.evidence.map(({ key, line }) => (
              <div key={key}><dt>{key}</dt><dd>{line || "No supporting line found"}</dd></div>
            ))}
          </dl>
        </details>
      )}
      {canConfirm && (
        <>
          <button className="outline" aria-pressed={confirmed} onClick={onConfirm}>
            {confirmed ? "Undo my review" : "I checked and meet these requirements"}
          </button>
          <small>Applies to this list only. Refreshing jobs resets your review.</small>
        </>
      )}
    </section>
  );
}
