"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AdminGate from "@/components/AdminGate";
import Pagination from "@/components/Pagination";
import { fetchAll, getSupabase, imageUrl } from "@/lib/supabase";
import { PARAMS, type ParamKey } from "@/lib/scale";

type Stat = {
  id: string;
  filename: string;
  storage_path: string;
  active: boolean;
  created_at: string;
  n_ratings: number;
  median_seconds: number | null;
  metadata: Record<string, string> | null;
} & Record<`${ParamKey}_avg` | `${ParamKey}_sd`, number | null>;
type Rating = { id: string; image_id: string; user_id: string; created_at: string; updated_at: string; duration_ms: number | null } & Record<ParamKey, number>;
type Profile = { id: string; email: string | null; full_name: string | null };

type SortKey = "filename" | "n_ratings" | "median_seconds" | `${ParamKey}_avg`;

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
  const [sortKey, setSortKey] = useState<SortKey>("overall_design_avg");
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
              .select("id, image_id, user_id, overall_design, color_combination, layout_function, photo_quality, duration_ms, created_at, updated_at")
              .order("id")
              .range(f, t),
          ),
          fetchAll<Profile>((f, t) => sb.from("profiles").select("id, email, full_name").order("id").range(f, t)),
        ]);
        setStats(
          s.map((x) => {
            const out = { ...x, median_seconds: num(x.median_seconds) } as Stat;
            for (const p of PARAMS) {
              out[`${p.key}_avg`] = num(x[`${p.key}_avg`]);
              out[`${p.key}_sd`] = num(x[`${p.key}_sd`]);
            }
            return out;
          }),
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

  // Metadata columns (from the imported CSV), in the order they first appear. Prefixed "meta_" so
  // they never clash with the site's own columns (the CSV's image_id is not the site's image_id).
  const metaKeys = () => {
    const keys: string[] = [];
    for (const st of stats ?? []) for (const k of Object.keys(st.metadata ?? {})) if (!keys.includes(k)) keys.push(k);
    return keys;
  };
  const metaHeader = (keys: string[]) => keys.map((k) => `meta_${k}`);
  const metaValues = (keys: string[], st: Stat | undefined) => keys.map((k) => st?.metadata?.[k] ?? "");

  const downloadAverages = () => {
    const keys = metaKeys();
    const header = ["image_id", "filename", "active", "n_ratings", "median_seconds", ...PARAMS.flatMap((p) => [`${p.key}_avg`, `${p.key}_sd`]), ...metaHeader(keys)];
    const lines = [...(stats ?? [])]
      .sort((a, b) => (b.overall_design_avg ?? -1) - (a.overall_design_avg ?? -1))
      .map((s) => [
        s.id,
        s.filename,
        s.active,
        s.n_ratings,
        s.median_seconds,
        ...PARAMS.flatMap((p) => [s[`${p.key}_avg`], s[`${p.key}_sd`]]),
        ...metaValues(keys, s),
      ]);
    downloadCsv("image_rating_averages.csv", [header, ...lines]);
  };

  const downloadRaw = () => {
    const keys = metaKeys();
    const img = new Map((stats ?? []).map((s) => [s.id, s]));
    const prof = new Map(profiles.map((p) => [p.id, p]));
    const header = ["image_id", "filename", "rater_id", "rater_name", "rater_email", ...PARAMS.map((p) => p.key), "seconds_taken", "created_at", "updated_at", ...metaHeader(keys)];
    const lines = ratings.map((r) => [
      r.image_id,
      img.get(r.image_id)?.filename ?? "",
      r.user_id,
      prof.get(r.user_id)?.full_name ?? "",
      prof.get(r.user_id)?.email ?? "",
      ...PARAMS.map((p) => r[p.key]),
      r.duration_ms == null ? "" : (r.duration_ms / 1000).toFixed(1),
      r.created_at,
      r.updated_at,
      ...metaValues(keys, img.get(r.image_id)),
    ]);
    downloadCsv("image_ratings_raw.csv", [header, ...lines]);
  };

  if (error) return <p className="text-red-600">Couldn&apos;t load results: {error}</p>;
  if (!stats) return <p className="text-stone-500">Loading results…</p>;

  const cols: { key: SortKey; label: string; numeric: boolean }[] = [
    { key: "filename", label: "Image", numeric: false },
    { key: "n_ratings", label: "Ratings", numeric: true },
    ...PARAMS.map((p) => ({ key: `${p.key}_avg` as SortKey, label: p.label, numeric: true })),
    { key: "median_seconds", label: "Median time", numeric: true },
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
                  {s.metadata?.room_type && <span className="block text-xs text-stone-500">{s.metadata.room_type}</span>}
                </td>
                <td className={`px-3 py-2 text-right ${s.n_ratings ? "" : "text-stone-400"}`}>{s.n_ratings}</td>
                {PARAMS.map((p, i) => {
                  const avg = s[`${p.key}_avg`];
                  const sd = s[`${p.key}_sd`];
                  return (
                    <td key={p.key} className={`px-3 py-2 text-right ${i === 0 ? "font-semibold" : ""}`}>
                      {avg == null ? (
                        <span className="font-normal text-stone-400">—</span>
                      ) : (
                        <span className="inline-flex flex-col items-end">
                          <span className="inline-flex items-center gap-2">
                            {avg.toFixed(2)}
                            <span className="inline-block h-1.5 w-10 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
                              <span className="block h-full bg-emerald-600" style={{ width: `${((avg - 1) / 4) * 100}%` }} />
                            </span>
                          </span>
                          <span className="text-xs font-normal text-stone-500">{sd == null ? "SD —" : `SD ${sd.toFixed(2)}`}</span>
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className={`px-3 py-2 text-right ${s.median_seconds == null ? "text-stone-400" : ""}`}>
                  {s.median_seconds == null ? "—" : `${s.median_seconds.toFixed(1)} s`}
                </td>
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

      <p className="mt-8 text-sm text-stone-500">
        Who is rating, and how?{" "}
        <Link href="/admin/raters" className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400">
          See the Raters page
        </Link>
      </p>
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
