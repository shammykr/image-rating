"use client";

export const PAGE_SIZES = [25, 50, 100];

/** "Showing 1–25 of 312" + rows-per-page picker + First / Prev / page x of y / Next / Last. */
export default function Pagination({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
}: {
  page: number; // 1-based, already clamped by the caller
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const btn =
    "rounded-lg border border-stone-300 px-2.5 py-1 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 dark:border-stone-700";

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-stone-500">
      <span className="mr-auto" aria-live="polite">
        Showing {from}–{to} of {total}
      </span>
      <label className="mr-2 flex items-center gap-1.5">
        Rows per page
        <select
          value={pageSize}
          onChange={(e) => onPageSize(Number(e.target.value))}
          className="rounded-lg border border-stone-300 bg-transparent px-1.5 py-1 text-stone-900 dark:border-stone-700 dark:text-stone-100"
        >
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <button className={btn} onClick={() => onPage(1)} disabled={page <= 1} aria-label="First page">
        «
      </button>
      <button className={btn} onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
        ‹ Prev
      </button>
      <span className="px-1 text-stone-900 dark:text-stone-100">
        Page {page} of {totalPages}
      </span>
      <button className={btn} onClick={() => onPage(page + 1)} disabled={page >= totalPages} aria-label="Next page">
        Next ›
      </button>
      <button className={btn} onClick={() => onPage(totalPages)} disabled={page >= totalPages} aria-label="Last page">
        »
      </button>
    </div>
  );
}
