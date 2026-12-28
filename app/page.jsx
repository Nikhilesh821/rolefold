"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark, BriefcaseBusiness, Check, ChevronLeft, ExternalLink,
  MapPin, RefreshCw, Search, SearchX, X,
} from "lucide-react";
import {
  fetchCatalog, filterJobs, isNew, jobType, needsRefresh, timestamp, workMode,
} from "./discovery.mjs";
import { BoardReport } from "./report.jsx";
import "./jobs.css";

const bookmarksKey = "rolefold.saved.v1";
const defaults = { query: "", board: "", mode: "", sort: "recent", savedOnly: false };

function Details({ job, saved, toggle, back }) {
  const details = [workMode(job), jobType(job)].filter(Boolean);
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
        <small>{timestamp(job.updated) ? "Updated " + timestamp(job.updated) : "Checked " + timestamp(job.checked)}</small>
      </div>
      <h3>About the role</h3>
      <p>{job.description || "Open the employer’s posting for the full description."}</p>
    </article>
  );
}

export default function Jobs() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState([]);
  const [temporary, setTemporary] = useState(false);
  const [filters, setFilters] = useState(defaults);
  const [selected, select] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const list = useRef(null);
  const detail = useRef(null);

  useEffect(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(bookmarksKey) || "[]");
      if (Array.isArray(ids)) setSaved(ids.filter((id) => typeof id === "string"));
    } catch {
      setTemporary(true);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      setError(false);
      try {
        if (!attempt) {
          const cached = await fetchCatalog(false, signal);
          if (signal.aborted) return;
          if (cached.checked) setData(cached);
          if (!needsRefresh(cached)) return;
        }
        const fresh = await fetchCatalog(true, signal);
        if (!signal.aborted) setData(fresh);
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [attempt]);

  const visible = useMemo(() => filterJobs(data?.jobs || [], filters, saved), [data, filters, saved]);
  const job = visible.find((item) => item.id === selected) || visible[0];
  const showDetail = Boolean(job && job.id === selected);
  const offline = data && !data.responded;
  const bookmarked = data?.jobs.filter((row) => saved.includes(row.id)).length || 0;
  const change = (patch) => {
    setFilters((old) => ({ ...old, ...patch }));
    select(null);
    if (list.current) list.current.scrollTop = 0;
  };

  function toggle(id) {
    const next = saved.includes(id) ? saved.filter((key) => key !== id) : [...saved, id];
    setSaved(next);
    if (filters.savedOnly) select(null);
    try {
      localStorage.setItem(bookmarksKey, JSON.stringify(next));
    } catch {
      setTemporary(true);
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
        <select aria-label="Order results" value={filters.sort} onChange={(e) => change({ sort: e.target.value })}>
          <option value="recent">Latest updates</option><option value="company">Company A–Z</option>
        </select>
      </div>
      {data && <BoardReport data={data} />}
      {temporary && <p role="status">Storage is unavailable. Bookmarks will last only in this tab.</p>}
      {error && <p className="warning" role="alert">Refresh failed. {data ? "Showing the last check." : "Please try again."}</p>}
      {data && !offline && (
        <div className="switches">
          <button aria-pressed={!filters.savedOnly} onClick={() => change({ savedOnly: false })}>
            All jobs <span>{data.active}</span>
          </button>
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
                </button>
                <button aria-label={"Bookmark " + row.title + " at " + row.company} aria-pressed={saved.includes(row.id)}
                  className="bookmark" onClick={() => toggle(row.id)}>
                  <Bookmark fill={saved.includes(row.id) ? "currentColor" : "none"} />
                </button>
              </div>
            ))}
          </div>
          <div ref={detail} className="reader" role="region" aria-label="Selected role" tabIndex={0}>
            <Details job={job} saved={saved.includes(job.id)} toggle={() => toggle(job.id)} back={back} />
          </div>
        </div>
      ) : (
        <div className="panel empty" role="status">
          {loading ? <RefreshCw className="spinning" /> : data?.active ? <SearchX /> : <BriefcaseBusiness />}
          {loading ? <h2>Checking employer boards…</h2>
            : !data || offline ? <><h2>Job boards unavailable</h2><p>Try refreshing again in a minute.</p></>
            : !data.active ? <h2>No current technology openings in India</h2>
            : filters.savedOnly && !bookmarked ? <><h2>No saved openings</h2><p>Bookmark an active job to find it here.</p>
                <button className="outline" onClick={() => change(defaults)}>Browse all jobs</button></>
            : <><h2>No jobs match these filters</h2>
                <button className="outline" onClick={() => change(defaults)}><X />Clear filters</button></>}
        </div>
      )}
    </main>
  );
}
