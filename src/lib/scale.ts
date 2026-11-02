/** The single 1–5 rating question. Edit the wording here. */
export const QUESTION = "How good is this interior design?";

export const SCALE: { value: number; label: string }[] = [
  { value: 1, label: "Very poor" },
  { value: 2, label: "Poor" },
  { value: 3, label: "Okay" },
  { value: 4, label: "Good" },
  { value: 5, label: "Excellent" },
];

export const labelFor = (v: number | null | undefined) => SCALE.find((s) => s.value === v)?.label ?? "";
