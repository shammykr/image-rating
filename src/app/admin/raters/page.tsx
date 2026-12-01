"use client";

import { useEffect, useMemo, useState } from "react";
import AdminGate from "@/components/AdminGate";
import Pagination from "@/components/Pagination";
import { ActivityStrip, Avatar, Podium, ProgressRing } from "@/components/RaterVisuals";
import { fetchAll, getSupabase } from "@/lib/supabase";
import { SCALE } from "@/lib/scale";
import {
  agreementLabel,
  computeRaterStats,
  generosityLabel,
  initials,
  timeAgo,
  formatDuration,
  median,
  ratingTimes,
  FAST_SEC,
  FAST_MIN_RATINGS,
  type ProfileRow,
  type RaterStat,
  type RatingRow,
} from "@/lib/raterStats";

type SortKey = "count" | "recent" | "generous" | "tough" | "agreement" | "fastest" | "slowest";
const SORTS: { key: SortKey; label: string }[] = [
  { key: "count", label: "Most ratings" },
  { key: "recent", label: "Most recently active" },
  { key: "agreement", label: "Closest to others" },
  { key: "generous", label: "Most generous" },
  { key: "tough", label: "Toughest" },
  { key: "fastest", label: "Fastest per image" },
  { key: "slowest", label: "Slowest per image" },
];

// One colour per score, from 1 (rose) through 3 (neutral) to 5 (green). Used everywhere scores appear.
const SCORE_COLORS = ["#e11d48", "#f97316", "#a8a29e", "#14b8a6", "#059669"];

// Generous/tough and agreement are only shown once a rater shares at least this many images with others.
const MIN_SHARED = 3;
const judged = (s: RaterStat) => s.compared >= MIN_SHARED;

export default function RatersPage() {
  return (
    <AdminGate>
      <Raters />
    </AdminGate>
  );
}

function Raters() {
  const [ratings, setRatings] = useState<RatingRow[] | null>(null);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [activeIds, setActiveIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("count");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [now] = useState(() => Date.now()); // fixed "now" for this visit

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    (async () => {
      try {
        const [r, p, imgs] = await Promise.all([
          fetchAll<RatingRow>((f, t) =>
            sb.from("ratings").select("image_id, user_id, score:overall_design, duration_ms, created_at, updated_at").order("id").range(f, t),
          ),
          fetchAll<ProfileRow>((f, t) => sb.from("profiles").select("id, email, full_name, created_at").order("id").range(f, t)),
          fetchAll<{ id: string }>((f, t) => sb.from("images").select("id").eq("active", true).order("id").range(f, t)),
        ]);
        setProfiles(p);
        setActiveIds(new Set(imgs.map((i) => i.id)));
        // Rater stats are based on the Overall design score (returned as "score").
        setRatings(r);
      } catch (e) {
        setError((e as { message?: string })?.message ?? String(e));
      }
    })();
  }, []);

  const stats = useMemo(
    () => (ratings ? computeRaterStats(ratings, profiles, activeIds) : []),
    [ratings, profiles, activeIds],
  );

  // Rank is always by number of ratings, whatever the list is sorted by.
  const rankOf = useMemo(() => {
    const ranked = stats.filter((s) => s.count > 0).sort((a, b) => b.count - a.count);
    return new Map(ranked.map((s, i) => [s.id, i + 1]));
  }, [stats]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q ? stats.filter((s) => s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)) : stats;
    const nullsLast = (a: number | null, b: number | null, dir: 1 | -1) =>
      a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : (a - b) * dir;
    return [...filtered].sort((a, b) => {
      // People who signed in but haven't rated always go last.
      if (!a.count !== !b.count) return a.count ? -1 : 1;
      switch (sort) {
        case "recent":
          return (b.lastActive ?? "").localeCompare(a.lastActive ?? "");
        case "generous":
          return nullsLast(judged(a) ? a.bias : null, judged(b) ? b.bias : null, -1);
        case "tough":
          return nullsLast(judged(a) ? a.bias : null, judged(b) ? b.bias : null, 1);
        case "agreement":
          return nullsLast(judged(a) ? a.agreement : null, judged(b) ? b.agreement : null, 1);
        case "fastest":
          return nullsLast(a.medianSec, b.medianSec, 1);
        case "slowest":
          return nullsLast(a.medianSec, b.medianSec, -1);
        default:
          return b.count - a.count || (b.lastActive ?? "").localeCompare(a.lastActive ?? "");
      }
    });
  }, [stats, query, sort]);

  if (error) return <p className="text-red-600">Couldn&apos;t load raters: {error}</p>;
  if (!ratings) return <p className="text-stone-500">Loading raters…</p>;

  const active = stats.filter((s) => s.count > 0);
  const weekAgo = new Date(now - 7 * 86_400_000).toISOString();
  const activeThisWeek = active.filter((s) => (s.lastActive ?? "") >= weekAgo).length;
  const notStarted = stats.length - active.length;
  const podium = [...active].sort((a, b) => b.count - a.count).slice(0, 3);
  const overallMedian = median(
    [...new Set(ratings.map((r) => r.user_id))].flatMap((uid) => ratingTimes(ratings.filter((r) => r.user_id === uid)).seconds),
  );

  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = list.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Raters</h1>
      <p className="mt-1 max-w-2xl text-stone-500 dark:text-stone-400">
        {active.length === 0 ? (
          <>Nobody has rated yet. Share the site link and people will appear here as they rate.</>
        ) : (
          <>
            {active.length} {active.length === 1 ? "person has" : "people have"} rated {ratings.length}{" "}
            {ratings.length === 1 ? "time" : "times"}. {activeThisWeek} rated in the last 7 days
            {notStarted > 0 && (
              <>
                , and {notStarted} signed in but {notStarted === 1 ? "hasn't" : "haven't"} started
              </>
            )}
            .{overallMedian != null && <> A typical image takes {formatDuration(overallMedian)} to rate.</>}
          </>
        )}
      </p>

      {podium.length > 0 && (
        <Podium
          items={podium.map((r) => ({ key: r.id, name: r.name || r.email, count: r.count, seed: r.id, initials: initials(r.name, r.email) }))}
        />
      )}

      <div className="mt-10 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Search by name or email"
          aria-label="Search raters"
          className="w-full max-w-xs rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900"
        />
        <label className="ml-auto flex items-center gap-2 text-sm text-stone-500">
          Sort by
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortKey);
              setPage(1);
            }}
            className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ScoreKey />

      {list.length === 0 ? (
        <p className="mt-6 text-sm text-stone-500">{query ? `No one matches “${query}”.` : "No raters yet."}</p>
      ) : (
        <ol className="mt-3 divide-y divide-stone-200 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
          {pageRows.map((s) => (
            <RaterRow key={s.id} s={s} rank={rankOf.get(s.id) ?? null} activeTotal={activeIds.size} />
          ))}
        </ol>
      )}

      {list.length > 0 && (
        <Pagination
          page={currentPage}
          pageSize={pageSize}
          total={list.length}
          onPage={(p) => setPage(Math.min(Math.max(1, p), totalPages))}
          onPageSize={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}

/* ---------- One row per rater ---------- */

function RaterRow({ s, rank, activeTotal }: { s: RaterStat; rank: number | null; activeTotal: number }) {
  const pct = activeTotal ? Math.min(1, s.ratedActive / activeTotal) : 0;

  if (s.count === 0) {
    return (
      <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
        <span className="hidden w-7 md:block" />
        <Avatar seed={s.id} text={initials(s.name, s.email)} size={36} />
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-medium">{s.name || s.email}</p>
          {s.name && <p className="truncate text-xs text-stone-500">{s.email}</p>}
        </div>
        <p className="w-full text-stone-500 md:w-auto">
          {s.joined ? `Signed in ${timeAgo(s.joined).toLowerCase()}` : "Signed in"}, hasn&apos;t rated yet
        </p>
      </li>
    );
  }

  return (
    <li className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 px-4 py-4 md:grid-cols-[28px_minmax(180px,1.4fr)_72px_minmax(150px,1fr)_minmax(150px,1fr)_minmax(120px,0.9fr)]">
      <span className="hidden text-right text-sm font-semibold tabular-nums text-stone-400 md:block">{rank}</span>

      <div className="flex min-w-0 items-center gap-3">
        <Avatar seed={s.id} text={initials(s.name, s.email)} size={40} />
        <div className="min-w-0">
          <p className="truncate font-semibold">
            <span className="mr-1.5 text-stone-400 md:hidden">#{rank}</span>
            {s.name || s.email}
          </p>
          {s.name && <p className="truncate text-xs text-stone-500">{s.email}</p>}
          <p className="text-xs text-stone-500">Active {timeAgo(s.lastActive).toLowerCase()}</p>
          <TimeLine s={s} />
        </div>
      </div>

      <ProgressRing pct={pct} label={`${s.ratedActive} of ${activeTotal} images rated`} />

      <div className="col-span-2 md:col-span-1">
        <Fingerprint dist={s.dist} />
        <p className="mt-1 text-xs text-stone-500">
          {s.count} rating{s.count === 1 ? "" : "s"}, average overall {s.mean!.toFixed(1)}
        </p>
      </div>

      <Lean s={s} />

      <div className="col-span-2 md:col-span-1">
        <ActivityStrip days={s.activity} />
      </div>
    </li>
  );
}

/** The rater's score fingerprint: how often they give each score, 1 to 5. */
function Fingerprint({ dist }: { dist: number[] }) {
  const max = Math.max(1, ...dist);
  const total = dist.reduce((a, b) => a + b, 0);
  const desc = dist.map((n, i) => `${n} × ${i + 1}`).join(", ");
  return (
    <div className="flex h-12 items-end gap-1" role="img" aria-label={`Overall design scores given: ${desc}`}>
      {dist.map((n, i) => (
        <div key={i} className="flex h-full w-7 flex-col items-center justify-end" title={`${i + 1} – ${SCALE[i].label}: ${n} (${total ? Math.round((n / total) * 100) : 0}%)`}>
          <div
            className="w-full rounded-t-[4px]"
            style={{
              height: n ? `${Math.max(8, (n / max) * 100)}%` : "2px",
              background: n ? SCORE_COLORS[i] : "var(--empty-bar, #e7e5e4)",
            }}
          />
        </div>
      ))}
    </div>
  );
}

/** Generous / tough, and how close they are to everyone else, on a small number line. */
function Lean({ s }: { s: RaterStat }) {
  if (!judged(s)) {
    return (
      <div className="min-w-0">
        <p className="text-sm font-semibold text-stone-400">Too early to tell</p>
        <div className="mt-1.5 h-1.5 rounded-full bg-stone-200 dark:bg-stone-800" />
        <p className="mt-1.5 text-xs text-stone-500">
          Needs {MIN_SHARED}+ images also rated by others ({s.compared} so far)
        </p>
      </div>
    );
  }
  const bias = s.bias;
  // Map −1.5…+1.5 onto the line.
  const pos = bias == null ? 50 : Math.min(100, Math.max(0, ((bias + 1.5) / 3) * 100));
  const tone =
    bias == null ? "text-stone-400" : bias > 0.4 ? "text-emerald-700 dark:text-emerald-400" : bias < -0.4 ? "text-rose-600 dark:text-rose-400" : "";
  return (
    <div className="min-w-0">
      <p className={`text-sm font-semibold ${tone}`}>{generosityLabel(bias)}</p>
      <div className="relative mt-1.5 h-1.5 rounded-full bg-gradient-to-r from-rose-300 via-stone-200 to-emerald-300 dark:from-rose-900 dark:via-stone-700 dark:to-emerald-900">
        <span className="absolute left-1/2 top-[-3px] h-3 w-px bg-stone-400" aria-hidden="true" />
        {bias != null && (
          <span
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-stone-900 shadow dark:border-stone-900 dark:bg-white"
            style={{ left: `${pos}%` }}
            aria-hidden="true"
          />
        )}
      </div>
      <p className="mt-1.5 text-xs text-stone-500">
        {s.agreement == null
          ? agreementLabel(null)
          : `${agreementLabel(s.agreement)}, off by ${s.agreement.toFixed(1)} on average`}
      </p>
    </div>
  );
}

/** "12 s per image, 29 min in total" — exact when measured, marked "estimated" when based on gaps between ratings. */
function TimeLine({ s }: { s: RaterStat }) {
  if (s.medianSec == null) return <p className="text-xs text-stone-400">Time per image: not enough data yet</p>;
  const timed = s.timedExact + s.timedEstimated;
  const fast = s.medianSec < FAST_SEC && timed >= FAST_MIN_RATINGS;
  const estimated = s.timedEstimated > 0;
  return (
    <>
      <p className="text-xs text-stone-500" title={`${s.timedExact} measured, ${s.timedEstimated} estimated from the gap between ratings (breaks over 5 min ignored)`}>
        <span className="font-semibold text-stone-700 dark:text-stone-300">{formatDuration(s.medianSec)}</span> per image,{" "}
        {formatDuration(s.totalSec)} in total
        {estimated && <span className="text-stone-400">{s.timedExact ? " (partly estimated)" : " (estimated)"}</span>}
      </p>
      {fast && (
        <p className="mt-1 w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
          Very fast: check for careless rating
        </p>
      )}
    </>
  );
}

function ScoreKey() {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
      <span>Overall design scores (used for all stats on this page):</span>
      {SCALE.map((s, i) => (
        <span key={s.value} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SCORE_COLORS[i] }} />
          {s.value} {s.label}
        </span>
      ))}
    </div>
  );
}
