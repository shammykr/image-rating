export type ParamKey = "distortion" | "harmony" | "lighting" | "layout";

export const PARAMS: { key: ParamKey; label: string; help: string; low: string; high: string }[] = [
  {
    key: "distortion",
    label: "Distortion",
    help: "Warped lines, stretched or melted objects, visual glitches",
    low: "Heavily distorted",
    high: "No distortion",
  },
  {
    key: "harmony",
    label: "Harmony",
    help: "Colors, materials and styles work together",
    low: "Clashing",
    high: "Cohesive",
  },
  {
    key: "lighting",
    label: "Lighting",
    help: "Brightness, natural light, no harsh shadows or glare",
    low: "Poor",
    high: "Excellent",
  },
  {
    key: "layout",
    label: "Layout",
    help: "Furniture placement, walkways, use of space",
    low: "Awkward",
    high: "Well arranged",
  },
];

export type Scores = Partial<Record<ParamKey, number>>;
