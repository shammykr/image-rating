"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import Notice, { ConfigError } from "@/components/Notice";
import { getSupabase, imageUrl } from "@/lib/supabase";
import { useAuth } from "@/lib/useAuth";
import { PARAMS, PARAM_COLUMNS, type Scores } from "@/lib/scale";
import { licenseLabel } from "@/lib/csv";
import { fetchLeaderboard, standing, standingText, type Standing } from "@/lib/leaderboard";

type Img = {
  id: string;
  storage_path: string;
  filename: string;
  // Photo credit from the image's metadata (shown under the photo; the title is not shown, to avoid biasing raters).
  author?: string | null;
  license?: string | null;
  source?: string | null;
};

export default function RatePage() {
  const auth = useAuth();
  const router = useRouter();

  const [current, setCurrent] = useState<Img | null>(null);
  const [progress, setProgress] = useState({ rated: 0, total: 0 });
  const [draft, setDraft] = useState<Scores>({});
  const [activeRow, setActiveRow] = useState(0);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "saving" | "done" | "empty" | "error">("loading");
  const [error, setError] = useState("");
  const [imgLoaded, setImgLoaded] = useState(false);
  // The image's real pixel size, so it is never enlarged more than 2x (beyond that it looks pixelated).
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const MAX_ZOOM = 2;
  const [rankInfo, setRankInfo] = useState<Standing | null>(null);

  const skipped = useRef<string[]>([]);

  // Time the image is on screen before Submit: starts once the image has loaded,
  // pauses while the browser tab is hidden. Saved with the rating as duration_ms.
  const timer = useRef<{ running: boolean; acc: number; since: number | null }>({ running: false, acc: 0, since: null });
  const elapsedMs = () => {
    const t = timer.current;
    if (!t.running) return null;
    return Math.round(t.acc + (t.since != null ? performance.now() - t.since : 0));
  };
  const [history, setHistory] = useState<string[]>([]);

  const complete = PARAMS.every((p) => draft[p.key]);

  const showImage = (img: Img, existing: Scores = {}, isEdit = false) => {
    setCurrent(img);
    setDraft(existing);
    const firstEmpty = PARAMS.findIndex((p) => !existing[p.key]);
    setActiveRow(firstEmpty < 0 ? 0 : firstEmpty);
    setEditing(isEdit);
    setImgLoaded(false);
    setStatus("ready");
  };

  const loadNext = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    setStatus("loading");
    const { data, error } = await sb.rpc("next_image", { skip: skipped.current });
    if (error) {
      setError(error.message);
      setStatus("error");
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    setProgress({ rated: row?.rated_count ?? 0, total: row?.total_count ?? 0 });
    if (!row?.id) {
      setCurrent(null);
      setStatus((row?.total_count ?? 0) === 0 ? "empty" : "done");
      return;
    }
    showImage({
      id: row.id,
      storage_path: row.storage_path,
      filename: row.filename,
      author: row.photo_author,
      license: row.photo_license,
      source: row.photo_source,
    });
  }, []);

  // Leaderboard position, refreshed on load and after each saved rating. Failures are ignored (it's a nice-to-have).
  const refreshRank = useCallback(() => {
    fetchLeaderboard()
      .then((rows) => setRankInfo(standing(rows)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (auth.loading) return;
    if (!auth.session) {
      if (!auth.configError) router.replace("/");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the first image once signed in
    loadNext();
    refreshRank();
  }, [auth.loading, auth.session, auth.configError, router, loadNext, refreshRank]);

  // Set one rating, then move the highlight to the next unanswered row.
  const setScore = useCallback((row: number, value: number) => {
    setDraft((d) => {
      const next = { ...d, [PARAMS[row].key]: value };
      const after = PARAMS.findIndex((p, i) => i > row && !next[p.key]);
      const anyEmpty = PARAMS.findIndex((p) => !next[p.key]);
      setActiveRow(after >= 0 ? after : anyEmpty >= 0 ? anyEmpty : row);
      return next;
    });
  }, []);

  const submit = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !current || !auth.session || !PARAMS.every((p) => draft[p.key]) || status !== "ready") return;
    setStatus("saving");
    const { error } = await sb.from("ratings").upsert(
      {
        image_id: current.id,
        user_id: auth.session.user.id,
        overall_design: draft.overall_design,
        color_combination: draft.color_combination,
        layout_function: draft.layout_function,
        photo_quality: draft.photo_quality,
        duration_ms: elapsedMs(),
      },
      { onConflict: "image_id,user_id" },
    );
    if (error) {
      setError("Couldn't save that rating: " + error.message);
      setStatus("ready");
      return;
    }
    setError("");
    skipped.current = skipped.current.filter((id) => id !== current.id);
    setHistory((h) => [...h.filter((id) => id !== current.id), current.id].slice(-50));
    loadNext();
    refreshRank();
  }, [current, draft, auth.session, status, loadNext, refreshRank]);

  const skip = useCallback(() => {
    if (!current || status !== "ready") return;
    if (!skipped.current.includes(current.id)) skipped.current.push(current.id);
    setError("");
    loadNext();
  }, [current, status, loadNext]);

  const goBack = useCallback(async () => {
    const sb = getSupabase();
    const id = history.at(-1);
    if (!sb || !id || !auth.session) return;
    setStatus("loading");
    const [{ data: img }, { data: mine }] = await Promise.all([
      sb.from("images").select("id, storage_path, filename, metadata").eq("id", id).maybeSingle(),
      sb.from("ratings").select(PARAM_COLUMNS).eq("image_id", id).eq("user_id", auth.session.user.id).maybeSingle(),
    ]);
    setHistory((h) => h.slice(0, -1));
    if (!img) {
      loadNext();
      return;
    }
    const meta = ((img as { metadata?: Record<string, string> }).metadata ?? {}) as Record<string, string>;
    showImage(
      { id: img.id, storage_path: img.storage_path, filename: img.filename, author: meta.author, license: meta.license, source: meta.source_page },
      (mine as Scores | null) ?? {},
      true,
    );
  }, [auth.session, history, loadNext]);

  // Start a fresh timer for each image once it has loaded.
  useEffect(() => {
    timer.current = imgLoaded && current
      ? { running: true, acc: 0, since: document.hidden ? null : performance.now() }
      : { running: false, acc: 0, since: null };
  }, [imgLoaded, current]);

  // Pause the timer while the tab is hidden, resume when it is visible again.
  useEffect(() => {
    const onVisibility = () => {
      const t = timer.current;
      if (!t.running) return;
      if (document.hidden) {
        if (t.since != null) t.acc += performance.now() - t.since;
        t.since = null;
      } else if (t.since == null) {
        t.since = performance.now();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Keyboard: 1–5 rate the highlighted row (then move to the next), ↑/↓ change row, Enter submits.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (status !== "ready" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[1-5]$/.test(e.key)) {
        setScore(activeRow, Number(e.key));
        e.preventDefault();
      } else if (e.key === "ArrowDown") {
        setActiveRow((r) => Math.min(PARAMS.length - 1, r + 1));
        e.preventDefault();
      } else if (e.key === "ArrowUp") {
        setActiveRow((r) => Math.max(0, r - 1));
        e.preventDefault();
      } else if (e.key === "Enter") {
        submit();
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, submit, activeRow, setScore]);

  const pct = progress.total ? Math.round((progress.rated / progress.total) * 100) : 0;

  let body;
  if (auth.configError) body = <ConfigError />;
  else if (auth.loading || !auth.session || (status === "loading" && !current)) body = <Notice title="Loading…" />;
  else if (status === "error") body = <Notice title="Something went wrong">{error}</Notice>;
  else if (status === "empty")
    body = (
      <Notice title="No images yet">
        {auth.isAdmin ? "Upload images on the Images page to start collecting ratings." : "Check back soon — images are being added."}
      </Notice>
    );
  else if (status === "done")
    body = (
      <Notice title="All done — thank you! 🎉">
        <p>You&apos;ve rated all {progress.total} images. If more get added, they&apos;ll show up here.</p>
        {history.length > 0 && (
          <button onClick={goBack} className="mt-4 rounded-lg border border-stone-300 px-4 py-2 font-medium dark:border-stone-700">
            ← Change my last rating
          </button>
        )}
      </Notice>
    );
  else if (current)
    body = (
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div>
          <div className="relative flex h-[55vh] items-center justify-center overflow-hidden rounded-2xl bg-stone-100 dark:bg-stone-800 lg:h-[calc(100vh-150px)] lg:max-h-[780px]">
            <img
              key={current.id}
              src={imageUrl(current.storage_path)}
              alt="Room to rate"
              onLoad={(e) => {
                const el = e.currentTarget;
                setNatural({ w: el.naturalWidth, h: el.naturalHeight });
                setImgLoaded(true);
              }}
              ref={(el) => {
                if (el?.complete && el.naturalWidth) {
                  setNatural((n) => (n && n.w === el.naturalWidth && n.h === el.naturalHeight ? n : { w: el.naturalWidth, h: el.naturalHeight }));
                  setImgLoaded(true);
                }
              }}
              style={natural ? { maxWidth: natural.w * MAX_ZOOM, maxHeight: natural.h * MAX_ZOOM } : undefined}
              className={`h-full w-full object-contain transition-opacity duration-200 ${imgLoaded ? "opacity-100" : "opacity-0"}`}
            />
            {(!imgLoaded || status === "loading") && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-stone-500">Loading image…</div>
            )}
          </div>
          {current.author && (
            <p className="mt-2 text-xs text-stone-500">
              Photo:{" "}
              {current.source && /^https?:\/\//.test(current.source) ? (
                <a href={current.source} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                  {current.author}
                </a>
              ) : (
                current.author
              )}
              {current.license && (
                <>
                  ,{" "}
                  {/^https?:\/\//.test(current.license) ? (
                    <a href={current.license} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                      {licenseLabel(current.license)}
                    </a>
                  ) : (
                    current.license
                  )}
                </>
              )}
            </p>
          )}
          {editing && <p className="mt-2 text-sm text-stone-500">Changing your earlier rating</p>}
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
          <div className="mb-1.5 flex justify-between text-sm text-stone-500">
            <span>
              You&apos;ve rated {progress.rated} of {progress.total}
            </span>
            <span>{pct}%</span>
          </div>
          <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
            <div className="h-full bg-emerald-700 transition-all dark:bg-emerald-400" style={{ width: `${pct}%` }} />
          </div>
          {rankInfo && (
            <Link href="/leaderboard" className="mb-2 block text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-200">
              {standingText(rankInfo)} <span className="underline underline-offset-2">Leaderboard</span>
            </Link>
          )}

          {PARAMS.map((p, i) => (
            <div
              key={p.key}
              onClick={() => setActiveRow(i)}
              className={`-mx-2 mb-1 rounded-xl border px-2 py-2 ${
                i === activeRow ? "border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-800/60" : "border-transparent"
              }`}
            >
              <div className="flex items-baseline justify-between">
                <h3 className="font-semibold">{p.label}</h3>
                {draft[p.key] && <span className="text-xs text-stone-500">{draft[p.key]} / 5</span>}
              </div>
              <p className="mb-1.5 text-xs text-stone-500 dark:text-stone-400">{p.help}</p>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    aria-label={`${p.label} ${n}`}
                    aria-pressed={draft[p.key] === n}
                    onClick={(e) => {
                      e.stopPropagation();
                      setScore(i, n);
                    }}
                    className={`rounded-lg border py-2 font-semibold transition-colors ${
                      draft[p.key] === n
                        ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-stone-900"
                        : "border-stone-200 hover:border-emerald-600 dark:border-stone-700"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-stone-500 dark:text-stone-400">
                <span>1 · {p.low}</span>
                <span>{p.high} · 5</span>
              </div>
            </div>
          ))}

          <div className="mt-4 flex gap-2">
            {history.length > 0 && (
              <button
                onClick={goBack}
                title="Go back and change your last rating"
                className="rounded-xl border border-stone-200 px-3 py-2.5 font-semibold dark:border-stone-700"
              >
                ←
              </button>
            )}
            <button onClick={skip} className="rounded-xl border border-stone-200 px-4 py-2.5 font-semibold dark:border-stone-700">
              Skip
            </button>
            <button
              onClick={submit}
              disabled={!complete || status !== "ready"}
              className="flex-1 rounded-xl bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-40 dark:bg-emerald-400 dark:text-stone-900"
            >
              {status === "saving" ? "Saving…" : editing ? "Update & next" : "Submit & next"}
            </button>
          </div>
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
          <p className="mt-3 hidden text-xs text-stone-400 lg:block">
            Keys: 1–5 rate the highlighted row · ↑ ↓ move · Enter submits
          </p>
        </div>
      </div>
    );

  return (
    <>
      <Header auth={auth} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5">{body}</main>
    </>
  );
}
