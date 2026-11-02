import { getSupabase } from "./supabase";

/** One row from the leaderboard() database function. Contains no emails, scores or user ids. */
export type LbRow = {
  rank: number;
  display_name: string | null; // null = hidden or no name
  avatar_key: string;
  is_me: boolean;
  ratings: number;
  rated_active: number;
  total_active: number;
  activity: number[];
};

export const ANONYMOUS = "Anonymous rater";
export const lbName = (r: LbRow) => r.display_name ?? ANONYMOUS;
export const lbInitials = (r: LbRow) => {
  const parts = (r.display_name ?? "").replace(/\./g, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
};

export async function fetchLeaderboard(): Promise<LbRow[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.rpc("leaderboard");
  if (error) throw error;
  return (data ?? []) as LbRow[];
}

export type Standing =
  | { kind: "none" } // hasn't rated yet
  | { kind: "ranked"; rank: number; of: number; tied: boolean; toPass: { name: string; need: number } | null };

/** Where the signed-in person stands, and how many more ratings they need to move up one place. */
export function standing(rows: LbRow[]): Standing {
  const me = rows.find((r) => r.is_me);
  if (!me) return { kind: "none" };
  const tied = rows.some((r) => !r.is_me && r.ratings === me.ratings);
  // The closest person with more ratings than me.
  const above = rows.filter((r) => r.ratings > me.ratings).sort((a, b) => a.ratings - b.ratings)[0];
  return {
    kind: "ranked",
    rank: me.rank,
    of: rows.length,
    tied,
    toPass: above ? { name: above.display_name ?? "the next rater", need: above.ratings - me.ratings + 1 } : null,
  };
}

/** One short sentence, e.g. "You're #4 of 9. 6 more ratings to pass Hannah K." */
export function standingText(s: Standing): string {
  if (s.kind === "none") return "Rate your first image to join the leaderboard.";
  const place = s.tied ? `You're tied for #${s.rank}` : `You're #${s.rank}`;
  if (!s.toPass) return s.tied ? `${place}. One more rating puts you in the lead.` : `${place} of ${s.of}. You're in the lead.`;
  const sentence = `${place} of ${s.of}. ${s.toPass.need} more rating${s.toPass.need === 1 ? "" : "s"} to pass ${s.toPass.name}`;
  return sentence.endsWith(".") ? sentence : sentence + "."; // names like "Priya R." already end with a full stop
}
