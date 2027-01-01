"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Bookmark, BriefcaseBusiness, Check, ChevronLeft, ExternalLink,
  MapPin, RefreshCw, Search, SearchX, X,
} from "lucide-react";
import {
  currentCatalog, fetchCatalog, filterJobs, isCurrent, isNew, jobType, needsRefresh, timestamp, workMode, untrackedJobs,
} from "./discovery.mjs";
import Link from "next/link";
import { blank } from "./engine.mjs";
import { storage, bookmarkKey, protectedMode, updateBookmarks } from "./files.mjs";
import { prepareJob, screen, payLabels } from "./matching.mjs";
import { Eligibility, labels } from "./eligibility.jsx";
import { ResumeReview } from "./resume-review.jsx";
import { BoardReport } from "./report.jsx";
import "./jobs.css";


// Browsers notify other tabs of storage changes. Also notify this tab after a write.
function subscribeToBookmarks(update) {
  window.addEventListener("storage", update);
  window.addEventListener("rolefold:bookmarks", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("rolefold:bookmarks", update);
  };
}

function readBookmarks() {
  try {
    if (protectedMode()) return "[]";
    return localStorage.getItem(bookmarkKey) || "[]";
  } catch {
    return null;
  }
}

function bookmarkIds(raw) {
  try {
    const ids = JSON.parse(raw);
    if (Array.isArray(ids)) return ids.filter((id) => typeof id === "string");
  } catch {
    // Invalid storage should not stop discovery.
  }
  return [];
}

const defaults = { query: "", board: "", mode: "", sort: "", savedOnly: false, status: "" };

function Details({ job, profile, saved, toggle, back, onConfirm }) {
  const details = [workMode(job), jobType(job), ...payLabels(job.terms)].filter(Boolean);
  return (
    <article className="panel detail" aria-label="Job description">
      <button className="back" onClick={back}><ChevronLeft />Back to results</button>
      <div className="company-line">
        <span className="monogram" aria-hidden="true">{job.company.slice(0, 2).toUpperCase()}</span>
        <div><strong>{job.company}</strong><small>{job.source}</small></div>
        <button className="outline save" aria-pressed={saved} onClick={toggle}>
          {saved ? <Check /> : <Bookmark />}{saved ? "Saved" : "Save"}
        </button>
      </div>
      <h2>{job.title}</h2>
      <div className="facts">
        <span><MapPin />{job.city}</span>
        {details.map((item) => <span key={item}>{item}</span>)}
      </div>
      <div className="posting">
        <a className="primary" href={job.link} target="_blank" rel="noopener noreferrer">
          View posting <ExternalLink />
        </a>
        <small>{job.reviewed ? "Imported review " + timestamp(job.reviewed) : "Board checked " + timestamp(job.checked)}. Verify availability on the employer site.</small>
      </div>
      {job.checks && <Eligibility key={job.id} job={job} onConfirm={onConfirm} />}
      {job.checks?.pass && <ResumeReview key={job.id + ":" + profile.revision} job={job} profile={profile} />}
      <h3>About the role</h3>
      <p>{job.description || "Open the employer’s posting for the full description."}</p>
    </article>
  );
}

export default function Jobs() {
  const [snapshot, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const raw = useSyncExternalStore(subscribeToBookmarks, readBookmarks, () => "[]");
  const [localOnly, setLocalOnly] = useState(null);
  const saved = useMemo(() => localOnly ?? bookmarkIds(raw), [localOnly, raw]);
  const temporary = !protectedMode() && (raw === null || localOnly !== null);
  const revision = useRef(0);
  const [bookmarkError, warn] = useState("");
  const [filters, setFilters] = useState(defaults);
  const [selected, select] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [profile, setProfile] = useState(undefined);
  const [tracked, setTracked] = useState([]);
  const [profileError, setProfileError] = useState(false);
  const [confirmations, setConfirmations] = useState(new Set());
  const [now, setNow] = useState(Date.now);
  const list = useRef(null);
  const detail = useRef(null);

  useEffect(() => {
    let active = true;
    let read = 0;
    async function loadProfile(event) {
      if (event?.type === "storage" && event.key !== "rolefold.profile.revision") return;
      const request = ++read;
      try {
        const value = await storage("personal");
        if (!active || request !== read) return;
        revision.current = value?.revision ?? 0;
        if (protectedMode()) setLocalOnly(value?.saved || []);
        setTracked((value?.apps || []).map(({job}) => ({ id: job.id, link: job.link })));
        setProfile(value?.p?.verified ? { ...blank, ...value.p, revision: value.revision ?? 0 } : null);
        setProfileError(false);
      } catch {
        if (!active || request !== read) return;
        setTracked([]);
        setProfileError(true);
        setProfile(null);
      }
      setConfirmations(new Set());
      if (event) {
        setFilters(defaults);
        select(null);
      }
    }
    loadProfile();
    window.addEventListener("storage", loadProfile);
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      active = false;
      window.removeEventListener("storage", loadProfile);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let preview;
    async function load() {
      setLoading(true);
      setError(false);
      try {
        if (!attempt) {
          const cached = await fetchCatalog(false, signal);
          if (signal.aborted) return;
          setData(cached);
          if (!cached.active) {
            // Show early results on a cold database while slow boards finish.
            preview = setTimeout(async () => {
              try {
                const partial = await fetchCatalog(false, signal);
                if (!signal.aborted && partial.active) setData((old) => old === cached ? partial : old);
              } catch { /* The full refresh below owns error reporting. */ }
            }, 5000);
          }
          if (!needsRefresh(cached)) return;
        }
        const fresh = await fetchCatalog(true, signal);
        if (!signal.aborted) {
          setConfirmations(new Set());
          setNow(Date.now());
          setData(fresh);
        }
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        clearTimeout(preview);
        if (!signal.aborted) setLoading(false);
      }
    }
    load();
    return () => { clearTimeout(preview); controller.abort(); };
  }, [attempt]);

  const data = useMemo(() => currentCatalog(snapshot, now), [snapshot, now]);
  const prepared = useMemo(() => {
    if (!snapshot || profile === undefined) return [];
    const jobs = untrackedJobs(snapshot.jobs, tracked);
    return profile ? jobs.map(prepareJob) : jobs;
  }, [snapshot, profile, tracked]);
  // Time updates remove expired rows without resetting an unchanged approval.
  const evaluated = useMemo(() => screen(prepared, profile, confirmations),
    [prepared, profile, confirmations]);
  const screened = useMemo(() => evaluated.filter((j) => isCurrent(j, now)), [evaluated, now]);
  const counts = { eligible: 0, review: 0, excluded: 0 };
  if (profile) for (const row of screened) counts[row.status]++;
  const status = profile && !filters.savedOnly ? filters.status || "eligible" : "";
  const sort = filters.sort || (profile ? (String(profile.exp) === "0" && status === "review" ? "entry" : "best") : "recent");
  const visible = useMemo(() => filterJobs(screened, { ...filters, sort, status }, saved),
    [screened, filters, sort, status, saved]);
  const job = visible.find((item) => item.id === selected) || visible[0];
  const showDetail = Boolean(job && job.id === selected);
  const offline = data && !data.responded;
  const bookmarked = screened.filter((row) => saved.includes(row.id)).length;
  const change = (patch) => {
    setFilters((old) => ({ ...old, ...patch }));
    select(null);
    if (list.current) list.current.scrollTop = 0;
  };

  function confirmJob() {
    const original = prepared.find((row) => row.id === job.id);
    if (!original || !isCurrent(original)) { setNow(Date.now()); return; }
    const next = new Set(confirmations);
    if (next.has(original)) next.delete(original);
    else next.add(original);
    setConfirmations(next);
    setFilters({ ...filters, status: next.has(original) ? "eligible" : "review" });
    select(job.id);
  }

  async function toggle(id) {
    const current = localOnly ?? bookmarkIds(readBookmarks());
    const next = current.includes(id) ? current.filter((key) => key !== id) : [...current, id];
    if (filters.savedOnly) select(null);
    if (protectedMode()) {
      try {
        const record = await updateBookmarks(revision.current, next);
        revision.current = record.revision;
        setLocalOnly(next);
        setProfile((p) => p && { ...p, revision: record.revision });
        warn("");
      } catch { warn("Could not save bookmark. Reload and try again."); }
      return;
    }
    try {
      localStorage.setItem(bookmarkKey, JSON.stringify(next));
      setLocalOnly(null);
      window.dispatchEvent(new Event("rolefold:bookmarks"));
    } catch {
      setLocalOnly(next);
    }
  }

  function choose(id) {
    select(id);
    requestAnimationFrame(() => {
      if (!detail.current) return;
      detail.current.scrollTop = 0;
      if (window.matchMedia("(max-width: 800px)").matches) {
        detail.current.focus();
        detail.current.scrollIntoView({ block: "start" });
      }
    });
  }

  function back() {
    const lastChoice = list.current?.querySelector('[aria-current="true"]');
    select(null);
    requestAnimationFrame(() => lastChoice?.focus());
  }

  return (
    <main className="jobs">
      <div className="title">
        <div>
          <h1>Jobs in India</h1>
          <p className="sub">{data?.checked ? "Last checked " + timestamp(data.checked) : "Technology roles from employer job boards"}</p>
        </div>
        <button className="primary refresh" disabled={loading} onClick={() => setAttempt((n) => n + 1)}>
          <RefreshCw className={loading ? "spinning" : ""} />{loading ? "Checking…" : "Refresh jobs"}
        </button>
      </div>
      <div className="toolbar">
        <div className="searchbox">
          <Search />
          <input type="search" aria-label="Search jobs" placeholder="Role, skill, city or company"
            value={filters.query} onChange={(e) => change({ query: e.target.value })} />
        </div>
        <select aria-label="Employer" value={filters.board} onChange={(e) => change({ board: e.target.value })}>
          <option value="">All companies</option>
          {data?.sources.slice().sort((a, b) => a.company.localeCompare(b.company)).map((s) =>
            <option value={s.board} key={s.board}>{s.company} ({s.count})</option>)}
        </select>
        <select aria-label="Work mode" value={filters.mode} onChange={(e) => change({ mode: e.target.value })}>
          <option value="">All work modes</option>
          <option>Remote</option><option>Hybrid</option><option>On-site</option>
        </select>
        <select aria-label="Order results" value={sort} onChange={(e) => change({ sort: e.target.value })}>
          {profile && <option value="best">Best match</option>}
          {profile && <option value="entry">Early career first</option>}
          <option value="recent">Latest updates</option><option value="company">Company A–Z</option>
        </select>
      </div>
      {data && <BoardReport data={data} />}
      {profile === null && (
        <p className="match-note">{profileError ? "Profile unavailable. Check your browser storage." :
          <><Link href="/profile">Save a profile</Link> to check eligibility and compare résumé skills.</>}</p>
      )}
      {!!tracked.length && <p className="match-note">Jobs with a packet or submission are in <Link href="/applications">Applications</Link> and hidden here.</p>}
      {bookmarkError && <p role="alert">{bookmarkError}</p>}
      {temporary && <p role="status">Storage is unavailable. Bookmarks will last only in this tab.</p>}
      {error && <p className="warning" role="alert">Refresh failed. {data ? "Showing the last check." : "Please try again."}</p>}
      {data && !offline && profile !== undefined && (
        <div className="switches">
          {profile ? Object.entries(labels).map(([key, label]) => (
            <button key={key} aria-pressed={status === key}
              onClick={() => change({ savedOnly: false, status: key })}>
              {label} <span>{counts[key]}</span>
            </button>
          )) : (
            <button aria-pressed={!filters.savedOnly} onClick={() => change({ savedOnly: false })}>
              All jobs <span>{screened.length}</span>
            </button>
          )}
          <button aria-pressed={filters.savedOnly} onClick={() => change({ savedOnly: true })}>
            <Bookmark /> Saved <span>{bookmarked}</span>
          </button>
          <small aria-live="polite">{visible.length} {visible.length === 1 ? "result" : "results"}</small>
        </div>
      )}
      {job ? (
        <div className={"results" + (showDetail ? " opened" : "")}>
          <div ref={list} className="role-list" aria-label="Job results" role="region">
            {visible.map((row) => (
              <div className={"panel result" + (row.id === job.id ? " chosen" : "")} key={row.id}>
                <button className="choose" aria-current={row.id === job.id} onClick={() => choose(row.id)}>
                  <span className="employer">{row.company}{isNew(row) && <span className="new">New</span>}</span>
                  <strong>{row.title}</strong>
                  <span className="place"><MapPin />{row.city}</span>
                  {!!payLabels(row.terms).length && <span className="place">{payLabels(row.terms).join(" · ")}</span>}
                  {row.entryHint && <small>{row.entryHint}</small>}
                  {!!row.checks?.pass && !!row.checks.yes.length && <small>Meets {row.checks.yes.slice(0, 3).join(" · ")}</small>}
                  {row.checks && <span className={"status " + row.status}>
                    {labels[row.status]}{row.coverage.score !== null && " · " + row.coverage.score + "% résumé coverage"}
                  </span>}
                </button>
                <button aria-label={"Bookmark " + row.title + " at " + row.company} aria-pressed={saved.includes(row.id)}
                  className="bookmark" onClick={() => toggle(row.id)}>
                  <Bookmark fill={saved.includes(row.id) ? "currentColor" : "none"} />
                </button>
              </div>
            ))}
          </div>
          <div ref={detail} className="reader" role="region" aria-label="Selected role" tabIndex={0}>
            <Details job={job} profile={profile} saved={saved.includes(job.id)} toggle={() => toggle(job.id)} back={back} onConfirm={confirmJob} />
          </div>
        </div>
      ) : (
        <div className="panel empty" role="status">
          {loading ? <RefreshCw className="spinning" /> : data?.active ? <SearchX /> : <BriefcaseBusiness />}
          {profile === undefined ? <h2>Checking profile…</h2>
            : loading ? <h2>Checking employer boards…</h2>
            : !data || offline ? <><h2>Job boards unavailable</h2><p>Try refreshing again in a minute.</p></>
            : !data.active ? <h2>No current technology openings in India</h2>
            : filters.savedOnly && !bookmarked ? <><h2>No saved openings</h2><p>Bookmark an active job to find it here.</p>
                <button className="outline" onClick={() => change(defaults)}>Browse all jobs</button></>
            : status && !counts[status] ? <><h2>No jobs in “{labels[status]}”</h2>
                {status === "eligible" && counts.review > 0 ?
                  <><p>Some requirements still need checking. Only confirmed matches appear here.</p>
                  <button className="outline" onClick={() => change({ status: "review" })}>
                    Review requirements for {counts.review} {counts.review === 1 ? "job" : "jobs"}
                  </button></> : <p>Check another category or <Link href="/profile">review your profile</Link>.</p>}</>
            : <><h2>No jobs match these filters</h2>
                <button className="outline" onClick={() => change(defaults)}><X />Clear filters</button></>}
        </div>
      )}
    </main>
  );
}
