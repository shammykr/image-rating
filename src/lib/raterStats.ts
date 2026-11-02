export type RatingRow = { image_id: string; user_id: string; score: number; created_at: string; updated_at: string };
export type ProfileRow = { id: string; email: string | null; full_name: string | null; created_at?: string };

export type RaterStat = {
  id: string;
  name: string;
  email: string;
  count: number; // ratings given
  ratedActive: number; // of the images currently shown to raters
  mean: number | null; // average score this person gives
  dist: [number, number, number, number, number]; // how many 1s, 2s, 3s, 4s, 5s
  bias: number | null; // average (their score - others' average on the same image); + = generous
  agreement: number | null; // average |their score - others' average on the same image|; lower = closer
  compared: number; // ratings that had at least one other rater to compare with
  lastActive: string | null; // ISO
  activity: number[]; // ratings per day, last 14 days, oldest first
  joined: string | null;
};

const DAY = 86_400_000;
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function computeRaterStats(
  ratings: RatingRow[],
  profiles: ProfileRow[],
  activeImageIds: Set<string>,
  now = new Date(),
): RaterStat[] {
  // Sum and count of scores per image, to get "everyone else's" average quickly.
  const imgSum = new Map<string, number>();
  const imgCnt = new Map<string, number>();
  for (const r of ratings) {
    imgSum.set(r.image_id, (imgSum.get(r.image_id) ?? 0) + r.score);
    imgCnt.set(r.image_id, (imgCnt.get(r.image_id) ?? 0) + 1);
  }

  // The last 14 local days, oldest first.
  const days: string[] = [];
  for (let i = 13; i >= 0; i--) days.push(dayKey(new Date(now.getTime() - i * DAY)));
  const dayIndex = new Map(days.map((d, i) => [d, i]));

  const byUser = new Map<string, RatingRow[]>();
  for (const r of ratings) {
    const list = byUser.get(r.user_id);
    if (list) list.push(r);
    else byUser.set(r.user_id, [r]);
  }

  const profileById = new Map(profiles.map((p) => [p.id, p]));
  const ids = new Set<string>([...profiles.map((p) => p.id), ...byUser.keys()]);

  return [...ids].map((id) => {
    const mine = byUser.get(id) ?? [];
    const p = profileById.get(id);
    const dist: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    const activity = new Array(14).fill(0);
    let sum = 0;
    let biasSum = 0;
    let absSum = 0;
    let compared = 0;
    let ratedActive = 0;
    let last: string | null = null;

    for (const r of mine) {
      sum += r.score;
      if (r.score >= 1 && r.score <= 5) dist[r.score - 1]++;
      if (activeImageIds.has(r.image_id)) ratedActive++;
      const othersCnt = (imgCnt.get(r.image_id) ?? 0) - 1;
      if (othersCnt > 0) {
        const othersAvg = ((imgSum.get(r.image_id) ?? 0) - r.score) / othersCnt;
        biasSum += r.score - othersAvg;
        absSum += Math.abs(r.score - othersAvg);
        compared++;
      }
      const when = r.updated_at > r.created_at ? r.updated_at : r.created_at;
      if (!last || when > last) last = when;
      const idx = dayIndex.get(dayKey(new Date(r.created_at)));
      if (idx !== undefined) activity[idx]++;
    }

    return {
      id,
      name: p?.full_name || "",
      email: p?.email || "",
      count: mine.length,
      ratedActive,
      mean: mine.length ? sum / mine.length : null,
      dist,
      bias: compared ? biasSum / compared : null,
      agreement: compared ? absSum / compared : null,
      compared,
      lastActive: last,
      activity,
      joined: p?.created_at ?? null,
    };
  });
}

export function generosityLabel(bias: number | null): string {
  if (bias == null) return "Not enough overlap yet";
  if (bias > 0.4) return "Generous";
  if (bias < -0.4) return "Tough";
  return "In line with others";
}

export function agreementLabel(a: number | null): string {
  if (a == null) return "No shared images yet";
  if (a < 0.75) return "Close to others";
  if (a < 1.25) return "Somewhat different";
  return "Often different";
}

export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "Never";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "Just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString();
}

/** Stable, pleasant colour per person, for the initials disc. */
export function avatarColor(id: string): string {
  const hues = [12, 32, 160, 190, 215, 260, 290, 340];
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${hues[h % hues.length]} 45% 42%)`;
}

export function initials(name: string, email: string): string {
  const src = name.trim() || email.split("@")[0] || "?";
  const parts = src.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}
