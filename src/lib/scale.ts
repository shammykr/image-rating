/** The four 1–5 ratings asked for every image. Edit the wording here. 5 is always the best end. */
export type ParamKey = "overall_design" | "color_combination" | "layout_function" | "photo_quality";

export const PARAMS: { key: ParamKey; label: string; help: string; low: string; high: string }[] = [
  {
    key: "overall_design",
    label: "Overall design",
    help: "How good is the room’s design as a whole?",
    low: "Very poor",
    high: "Excellent",
  },
  {
    key: "color_combination",
    label: "Color combination",
    help: "Do the colors and materials work well together?",
    low: "Clashing",
    high: "Harmonious",
  },
  {
    key: "layout_function",
    label: "Layout and function",
    help: "Is the furniture well placed and the space practical to use?",
    low: "Awkward",
    high: "Well planned",
  },
  {
    key: "photo_quality",
    label: "Photo quality",
    help: "Is the photo itself sharp, well lit and well framed?",
    low: "Very poor",
    high: "Excellent",
  },
];

export type Scores = Partial<Record<ParamKey, number>>;

/** The four rating columns, for database selects (kept literal so the Supabase client can type it). */
export const PARAM_COLUMNS = "overall_design, color_combination, layout_function, photo_quality" as const;

/** Word labels for the 1–5 points of the Overall design scale (used on the Raters page). */
export const SCALE: { value: number; label: string }[] = [
  { value: 1, label: "Very poor" },
  { value: 2, label: "Poor" },
  { value: 3, label: "Okay" },
  { value: 4, label: "Good" },
  { value: 5, label: "Excellent" },
];
