"use client";

import { useEffect, useMemo, useState } from "react";
import AdminGate from "@/components/AdminGate";
import Pagination from "@/components/Pagination";
import { fetchAll, getSupabase, imageUrl } from "@/lib/supabase";

type Stat = {
  id: string;
  filename: string;
  storage_path: string;
  active: boolean;
  created_at: string;
  n_ratings: number;
  avg_score: number | null;
  stddev_score: number | null;
};
type Rating = { id: string; image_id: string; user_id: string; score: number; created_at: string; updated_at: string };
type Profile = { id: string; email: string | null; full_name: string | null };

type SortKey = "filename" | "n_ratings" | "avg_score" | "stddev_score";

export default function ResultsPage() {
  return (
    <AdminGate>
      <Results />
    </AdminGate>
  );
}

const num = (v: unknown) => (v == null ? null : Number(v));

function Results() {
  const [stats, setStats] = useState<Stat[] | null>(null);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [error, setError] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("avg_score");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [showHidden, setShowHidden] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    (async () => {
      try {
        const [s, r, p] = await Promise.all([
          fetchAll<Stat>((f, t) => sb.from("image_stats").select("*").order("id").range(f, t)),
          fetchAll<Rating>((f, t) =>
            sb
              .from("ratings")
              .select("id, image_id, user_id, score, created_at, updated_at")
              .order("id")
              .range(f, t),
          ),
          fetchAll<Profile>((f, t) => sb.from("profiles").select("id, email, full_name").order("id").range(f, t)),
        ]);
        setStats(
          s.map((x) => ({
            ...x,
            avg_score: num(x.avg_score),
            stddev_score: num(x.stddev_score),
          })),
        );
        setRatings(r);
        setProfiles(p);
      } catch (e) {
        setError((e as { message?: string })?.message ?? String(e));
      }
    })();
  }, []);

  const rows = useMemo(() => {
    const list = (stats ?? []).filter((s) => showHidden || s.active);
    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const va = a[sortKey];
      const vb = b[sortKey];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number)) * dir;
    });
  }, [stats, sortKey, sortDir, showHidden]);

  const raters = useMemo(() => {
    const byUser = new Map<string, number>();
    for (const r of ratings) byUser.set(r.user_id, (byUser.get(r.user_id) ?? 0) + 1);
    const prof = new Map(profiles.map((p) => [p.id, p]));
    return [...byUser.entries()]
      .map(([id, n]) => ({ id, n, name: prof.get(id)?.full_name || "", email: prof.get(id)?.email || "" }))
      .sort((a, b) => b.n - a.n);
  }, [ratings, profiles]);

  // Current page, clamped in case the list got shorter (e.g. hidden images excluded).
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const sortBy = (k: SortKey) => {
    setPage(1);
    if (k === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir(k === "filename" ? "asc" : "desc");
    }
  };

  const downloadAverages = () => {
    const header = ["image_id", "filename", "active", "n_ratings", "avg_score", "stddev_score"];
    const lines = [...(stats ?? [])]
      .sort((a, b) => (b.avg_score ?? -1) - (a.avg_score ?? -1))
      .map((s) => [s.id, s.filename, s.active, s.n_ratings, s.avg_score, s.stddev_score]);
    downloadCsv("image_rating_averages.csv", [header, ...lines]);
  };

  const downloadRaw = () => {
    const img = new Map((stats ?? []).map((s) => [s.id, s.filename]));
    const prof = new Map(profiles.map((p) => [p.id, p]));
    const header = ["image_id", "filename", "rater_id", "rater_name", "rater_email", "score", "created_at", "updated_at"];
    const lines = ratings.map((r) => [
      r.image_id,
      img.get(r.image_id) ?? "",
      r.user_id,
      prof.get(r.user_id)?.full_name ?? "",
      prof.get(r.user_id)?.email ?? "",
      r.score,
      r.created_at,
      r.updated_at,
    ]);
    downloadCsv("image_ratings_raw.csv", [header, ...lines]);
  };

  if (error) return <p className="text-red-600">Couldn&apos;t load results: {error}</p>;
  if (!stats) return <p className="text-stone-500">Loading results…</p>;

  const cols: { key: SortKey; label: string; numeric: boolean }[] = [
    { key: "filename", label: "Image", numeric: false },
    { key: "n_ratings", label: "Ratings", numeric: true },
    { key: "avg_score", label: "Average score", numeric: true },
    { key: "stddev_score", label: "Std. dev.", numeric: true },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">
          <b className="text-stone-900 dark:text-stone-100">{stats.length}</b> images ·{" "}
          <b className="text-stone-900 dark:text-stone-100">{ratings.length}</b> ratings ·{" "}
          <b className="text-stone-900 dark:text-stone-100">{raters.length}</b> raters
        </p>
        <label className="mr-2 flex items-center gap-1.5 text-sm text-stone-500">
          <input type="checkbox" checked={showHidden} onChange={(e) => {
              setShowHidden(e.target.checked);
              setPage(1);
            }} /> Include hidden
        </label>
        <button onClick={downloadAverages} className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium dark:border-stone-700">
          Download averages CSV
        </button>
        <button onClick={downloadRaw} className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium dark:border-stone-700">
          Download raw ratings CSV
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-stone-200 dark:border-stone-800">
              <th className="w-20" />
              {cols.map((c) => (
                <th
                  key={c.key}
                  onClick={() => sortBy(c.key)}
                  className={`cursor-pointer select-none whitespace-nowrap px-3 py-2.5 text-xs font-semibold ${c.numeric ? "text-right" : "text-left"} ${
                    sortKey === c.key ? "text-stone-900 dark:text-stone-100" : "text-stone-500"
                  }`}
                >
                  {c.label}
                  {sortKey === c.key ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((s) => (
              <tr key={s.id} className={`border-b border-stone-100 last:border-0 dark:border-stone-800 ${s.active ? "" : "opacity-50"}`}>
                <td className="px-3 py-2">
                  <img src={imageUrl(s.storage_path)} alt="" loading="lazy" className="h-12 w-16 rounded-md bg-stone-200 object-cover dark:bg-stone-800" />
                </td>
                <td className="max-w-[240px] truncate px-3 py-2" title={s.filename}>
                  {s.filename}
                  {!s.active && <span className="ml-1 text-xs text-stone-400">(hidden)</span>}
                </td>
                <td className={`px-3 py-2 text-right ${s.n_ratings ? "" : "text-stone-400"}`}>{s.n_ratings}</td>
                <td className="px-3 py-2 text-right font-semibold">
                  {s.avg_score == null ? (
                    <span className="font-normal text-stone-400">—</span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      {s.avg_score.toFixed(2)}
                      <span className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
                        <span className="block h-full bg-emerald-600" style={{ width: `${((s.avg_score - 1) / 4) * 100}%` }} />
                      </span>
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right text-stone-500">{s.stddev_score == null ? "—" : s.stddev_score.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        page={currentPage}
        pageSize={pageSize}
        total={rows.length}
        onPage={(p) => setPage(Math.min(Math.max(1, p), totalPages))}
        onPageSize={(n) => {
          setPageSize(n);
          setPage(1);
        }}
      />

      <h2 className="mb-2 mt-8 font-semibold">Raters</h2>
      {raters.length === 0 ? (
        <p className="text-sm text-stone-500">No ratings yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <table className="w-full text-sm">
            <tbody>
              {raters.map((r) => (
                <tr key={r.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                  <td className="px-3 py-2">{r.name || "—"}</td>
                  <td className="px-3 py-2 text-stone-500">{r.email}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.n} rated</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function downloadCsv(filename: string, rows: unknown[][]) {
  const cell = (v: unknown) => {
    if (v == null) return "";
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
