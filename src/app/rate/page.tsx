"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import Notice, { ConfigError } from "@/components/Notice";
import { getSupabase, imageUrl } from "@/lib/supabase";
import { useAuth } from "@/lib/useAuth";
import { PARAMS, type Scores } from "@/lib/params";

type Img = { id: string; storage_path: string; filename: string };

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

  const skipped = useRef<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);

  const complete = PARAMS.every((p) => draft[p.key]);

  const showImage = (img: Img, scores: Scores = {}, isEdit = false) => {
    setCurrent(img);
    setDraft(scores);
    setEditing(isEdit);
    setImgLoaded(false);
    const firstEmpty = PARAMS.findIndex((p) => !scores[p.key]);
    setActiveRow(firstEmpty < 0 ? 0 : firstEmpty);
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
    showImage({ id: row.id, storage_path: row.storage_path, filename: row.filename });
  }, []);

  useEffect(() => {
    if (auth.loading) return;
    if (!auth.session) {
      if (!auth.configError) router.replace("/");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the first image once signed in
    loadNext();
  }, [auth.loading, auth.session, auth.configError, router, loadNext]);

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
        distortion: draft.distortion,
        harmony: draft.harmony,
        lighting: draft.lighting,
        layout: draft.layout,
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
  }, [current, draft, auth.session, status, loadNext]);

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
      sb.from("images").select("id, storage_path, filename").eq("id", id).maybeSingle(),
      sb.from("ratings").select("distortion, harmony, lighting, layout").eq("image_id", id).eq("user_id", auth.session.user.id).maybeSingle(),
    ]);
    setHistory((h) => h.slice(0, -1));
    if (!img) {
      loadNext();
      return;
    }
    showImage(img as Img, (mine as Scores) ?? {}, true);
  }, [auth.session, history, loadNext]);

  // Keyboard: 1–5 rate the highlighted row, ↑/↓ move, Enter submits.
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
  }, [status, activeRow, setScore, submit]);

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
          <div className="relative flex h-[55vh] items-center justify-center overflow-hidden rounded-2xl bg-stone-900 lg:h-[calc(100vh-150px)] lg:max-h-[780px]">
            <img
              key={current.id}
              src={imageUrl(current.storage_path)}
              alt="Room to rate"
              onLoad={() => setImgLoaded(true)}
              ref={(el) => {
                if (el?.complete && el.naturalWidth) setImgLoaded(true);
              }}
              className={`max-h-full max-w-full object-contain transition-opacity duration-200 ${imgLoaded ? "opacity-100" : "opacity-0"}`}
            />
            {(!imgLoaded || status === "loading") && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-stone-400">Loading image…</div>
            )}
          </div>
          {editing && <p className="mt-2 text-sm text-stone-500">Changing your earlier rating</p>}
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
          <div className="mb-1.5 flex justify-between text-sm text-stone-500">
            <span>
              You&apos;ve rated {progress.rated} of {progress.total}
            </span>
            <span>{pct}%</span>
          </div>
          <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
            <div className="h-full bg-emerald-700 transition-all dark:bg-emerald-400" style={{ width: `${pct}%` }} />
          </div>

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
              <div className="mt-1 flex justify-between text-[11px] text-stone-400">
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
