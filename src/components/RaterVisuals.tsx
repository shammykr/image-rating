"use client";

import { avatarColor } from "@/lib/raterStats";

/** Initials disc. Pass `anonymous` for a neutral disc with no initials. */
export function Avatar({
  seed,
  text,
  size,
  ring,
  anonymous = false,
}: {
  seed: string;
  text: string;
  size: number;
  ring?: string;
  anonymous?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background: anonymous ? "#a8a29e" : avatarColor(seed),
        boxShadow: ring ? `0 0 0 3px var(--ring-gap, #fff), 0 0 0 6px ${ring}` : undefined,
      }}
    >
      {anonymous ? "?" : text}
    </span>
  );
}

export function ProgressRing({ pct, label, size = 64 }: { pct: number; label: string; size?: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative justify-self-start" style={{ width: size, height: size }} title={label} role="img" aria-label={label}>
      <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-stone-200 dark:stroke-stone-700" />
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeLinecap="round" stroke="#059669" strokeDasharray={`${pct * c} ${c}`} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-semibold tabular-nums" style={{ fontSize: Math.max(10, size * 0.19) }}>
        {Math.round(pct * 100)}%
      </span>
    </div>
  );
}

/** Ratings per day for the last 14 days, oldest first. */
export function ActivityStrip({ days, caption = true }: { days: number[]; caption?: boolean }) {
  const max = Math.max(1, ...days);
  const total = days.reduce((a, b) => a + b, 0);
  return (
    <div>
      <div className="flex gap-[3px]" role="img" aria-label={`${total} ratings in the last 14 days`}>
        {days.map((n, i) => (
          <span
            key={i}
            className="h-4 flex-1 rounded-[3px]"
            title={`${n} rating${n === 1 ? "" : "s"} ${i === days.length - 1 ? "today" : `${days.length - 1 - i} day${days.length - 1 - i === 1 ? "" : "s"} ago`}`}
            style={{ background: n ? `rgba(5, 150, 105, ${0.25 + 0.75 * (n / max)})` : "var(--empty-bar, #e7e5e4)" }}
          />
        ))}
      </div>
      {caption && <p className="mt-1 text-xs text-stone-500">{total} in the last 14 days</p>}
    </div>
  );
}

export type PodiumItem = { key: string; name: string; count: number; seed: string; initials: string; anonymous?: boolean; isMe?: boolean };

const MEDALS = ["#d4a017", "#9ca3af", "#b4713d"]; // gold, silver, bronze

/** Top three, shown in 2 · 1 · 3 order with heights by count. `items` must be sorted best first. */
export function Podium({ items }: { items: PodiumItem[] }) {
  const top = items.slice(0, 3);
  if (!top.length) return null;
  const max = Math.max(1, top[0].count);
  const order = top.length === 3 ? [top[1], top[0], top[2]] : top.length === 2 ? [top[1], top[0]] : top;
  return (
    <section aria-label="Top raters" className="mt-8">
      <div className="mx-auto flex max-w-xl items-end justify-center gap-3 sm:gap-5">
        {order.map((it) => {
          const n = top.indexOf(it) + 1;
          const height = 56 + Math.round((it.count / max) * 104); // 56–160px
          return (
            <div key={it.key} className="flex w-1/3 max-w-[170px] flex-col items-center">
              <Avatar seed={it.seed} text={it.initials} size={n === 1 ? 64 : 52} ring={MEDALS[n - 1]} anonymous={it.anonymous} />
              <p className="mt-2 w-full truncate text-center text-sm font-semibold" title={it.name}>
                {it.name}
                {it.isMe && <span className="ml-1 font-normal text-emerald-700 dark:text-emerald-400">(you)</span>}
              </p>
              <p className="text-xs text-stone-500">
                {it.count} rating{it.count === 1 ? "" : "s"}
              </p>
              <div
                className="mt-2 flex w-full items-start justify-center rounded-t-xl pt-2 text-2xl font-bold text-white"
                style={{ height, background: MEDALS[n - 1] }}
                aria-label={`Place ${n}`}
              >
                {n}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mx-auto h-1.5 max-w-xl rounded-full bg-stone-300 dark:bg-stone-700" />
    </section>
  );
}
