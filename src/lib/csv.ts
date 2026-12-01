/** Parse CSV text into rows of { header: value }. Handles quoted fields, "" escapes, commas and line breaks inside quotes, CRLF and a BOM. */
export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const src = text.replace(/^﻿/, "");
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      record.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      record.push(field);
      field = "";
      if (record.some((f) => f !== "")) records.push(record);
      record = [];
    } else field += c;
  }
  record.push(field);
  if (record.some((f) => f !== "")) records.push(record);

  const headers = (records.shift() ?? []).map((h) => h.trim());
  const rows = records.map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])));
  return { headers, rows };
}

/** "images/bathroom_01.jpg" -> "bathroom_01.jpg" (also handles Windows back-slashes). */
export const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** "https://creativecommons.org/licenses/by/2.0/" -> "CC BY 2.0"; anything else is returned as is. */
export function licenseLabel(license: string | null | undefined): string {
  if (!license) return "";
  const m = license.match(/creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)\/([\d.]+)/i);
  if (!m) return license;
  if (m[1].toLowerCase() === "publicdomain") return m[2].toLowerCase() === "zero" ? "CC0" : "Public domain";
  return `CC ${m[2].toUpperCase()} ${m[3]}`;
}
