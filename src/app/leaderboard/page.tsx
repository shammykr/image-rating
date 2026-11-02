"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import Notice, { ConfigError } from "@/components/Notice";
import Pagination from "@/components/Pagination";
import { ActivityStrip, Avatar, Podium, ProgressRing } from "@/components/RaterVisuals";
import { getSupabase } from "@/lib/supabase";
import { useAuth } from "@/lib/useAuth";
import { ANONYMOUS, fetchLeaderboard, lbInitials, lbName, standing, standingText, type LbRow } from "@/lib/leaderboard";

export default function LeaderboardPage() {
  const auth = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<LbRow[] | null>(null);
  const [error, setError] = useState("");
  const [showName, setShowName] = useState<boolean | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const load = useCallback(async () => {
    try {
      setRows(await fetchLeaderboard());
      setError("");
    } catch (e) {
      setError((e as { message?: string })?.message ?? String(e));
    }
  }, []);

  useEffect(() => {
    if (auth.loading) return;
    if (!auth.session) {
      if (!auth.configError) router.replace("/");
      return;
    }
    const sb = getSupabase();
    const uid = auth.session.user.id;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load once signed in
    load();
    sb?.from("profiles")
      .select("show_name")
      .eq("id", uid)
      .maybeSingle()
      .then(({ data }) => setShowName(data ? data.show_name !== false : true));
  }, [auth.loading, auth.session, auth.configError, router, load]);

  const toggleName = async () => {
    const sb = getSupabase();
    if (!sb || showName == null || savingName) return;
    const next = !showName;
    setSavingName(true);
    const { error } = await sb.rpc("set_show_name", { show: next });
    setSavingName(false);
    if (error) {
      setError("Couldn't change your name setting: " + error.message);
      return;
    }
    setShowName(next);
    load();
  };

  let body;
  if (auth.configError) body = <ConfigError />;
  else if (auth.loading || !auth.session || (!rows && !error)) body = <Notice title="Loading…" />;
  else if (!rows) body = <Notice title="Couldn't load the leaderboard">{error}</Notice>;
  else {
    const st = standing(rows);
    const me = rows.find((r) => r.is_me) ?? null;
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(page, totalPages);
    const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    body = (
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Leaderboard</h1>
        <p className="mt-1 max-w-2xl text-stone-500 dark:text-stone-400">
          Ranked by how many images each person has rated. Only first names are shown, never emails or scores.
        </p>

        {/* Your standing */}
        <section
          aria-label="Your standing"
          className="mt-6 flex flex-wrap items-center gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/40"
        >
          {me ? (
            <Avatar seed={me.avatar_key} text={lbInitials(me)} size={48} anonymous={!me.display_name} />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-stone-300 text-xl text-white dark:bg-stone-700">?</span>
          )}
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-semibold">{standingText(st)}</p>
            {me && (
              <p className="text-sm text-stone-600 dark:text-stone-400">
                You&apos;ve rated {me.rated_active} of {me.total_active} images.
              </p>
            )}
          </div>
          <Link
            href="/rate"
            className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-400 dark:text-stone-900"
          >
            {me ? "Rate more" : "Start rating"}
          </Link>
        </section>

        {rows.length === 0 ? (
          <p className="mt-8 text-stone-500">Nobody has rated yet. Be the first.</p>
        ) : (
          <>
            <Podium
              items={rows.map((r) => ({
                key: r.avatar_key,
                name: lbName(r),
                count: r.ratings,
                seed: r.avatar_key,
                initials: lbInitials(r),
                anonymous: !r.display_name,
                isMe: r.is_me,
              }))}
            />

            <ol className="mt-10 divide-y divide-stone-200 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
              {pageRows.map((r) => (
                <li
                  key={r.avatar_key}
                  className={`grid grid-cols-[32px_auto_1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[32px_auto_minmax(140px,1fr)_96px_52px_minmax(140px,220px)] ${
                    r.is_me ? "bg-emerald-50/70 dark:bg-emerald-950/30" : ""
                  }`}
                >
                  <span className="text-right text-sm font-semibold tabular-nums text-stone-400">{r.rank}</span>
                  <Avatar seed={r.avatar_key} text={lbInitials(r)} size={36} anonymous={!r.display_name} />
                  <p className="min-w-0 truncate font-medium">
                    <span className={r.display_name ? "" : "text-stone-500"}>{lbName(r)}</span>
                    {r.is_me && (
                      <span className="ml-2 rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white dark:bg-emerald-400 dark:text-stone-900">
                        You
                      </span>
                    )}
                  </p>
                  <p className="text-right text-sm tabular-nums">
                    <b>{r.ratings}</b> <span className="text-stone-500">rated</span>
                  </p>
                  <div className="hidden sm:block">
                    <ProgressRing pct={r.total_active ? Math.min(1, r.rated_active / r.total_active) : 0} label={`${r.rated_active} of ${r.total_active} images rated`} size={44} />
                  </div>
                  <div className="col-span-4 col-start-1 sm:col-span-1 sm:col-start-auto">
                    <ActivityStrip days={r.activity} caption={false} />
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-stone-500">The green squares show ratings per day over the last 14 days.</p>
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
          </>
        )}

        {/* Name setting */}
        <section aria-label="Your name on the leaderboard" className="mt-10 flex items-start gap-3 border-t border-stone-200 pt-6 dark:border-stone-800">
          <button
            type="button"
            role="switch"
            aria-checked={showName ?? true}
            aria-label="Show my name on the leaderboard"
            disabled={showName == null || savingName}
            onClick={toggleName}
            className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              showName ?? true ? "bg-emerald-700 dark:bg-emerald-400" : "bg-stone-300 dark:bg-stone-700"
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${showName ?? true ? "left-[22px]" : "left-0.5"}`}
            />
          </button>
          <div>
            <p className="font-medium">Show my name on the leaderboard</p>
            <p className="text-sm text-stone-500">
              {showName === false
                ? `Others see you as “${ANONYMOUS}”. Your ratings still count.`
                : "Others see your first name and last initial. Turn this off to appear as “Anonymous rater”."}
            </p>
          </div>
        </section>
        {error && rows && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <>
      <Header auth={auth} />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">{body}</main>
    </>
  );
}
