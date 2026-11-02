"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AdminGate from "@/components/AdminGate";
import { fetchAll, getSupabase, imageUrl } from "@/lib/supabase";
import { resizeImage } from "@/lib/resizeImage";
import { sha256Hex } from "@/lib/hash";

type Row = { id: string; filename: string; storage_path: string; active: boolean; created_at: string; n_ratings: number };

export default function AdminImagesPage() {
  return (
    <AdminGate>
      <Images />
    </AdminGate>
  );
}

function Images() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [uploadMsg, setUploadMsg] = useState("");
  const [uploadNotes, setUploadNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [filter, setFilter] = useState<"all" | "active" | "hidden">("all");
  const [loadError, setLoadError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    try {
      const data = await fetchAll<Row>((from, to) =>
        sb
          .from("image_stats")
          .select("id, filename, storage_path, active, created_at, n_ratings")
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      setRows(data);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    load();
  }, [load]);

  const upload = async (list: FileList | File[]) => {
    const sb = getSupabase();
    if (!sb || busy) return;
    const files = [...list].filter((f) => f.type.startsWith("image/"));
    setUploadNotes([]);
    if (!files.length) {
      setUploadMsg("No image files selected.");
      return;
    }
    setBusy(true);
    let ok = 0;
    const duplicates: string[] = [];
    const failed: string[] = [];
    const seenInBatch = new Map<string, string>(); // hash -> filename, for repeats within this upload

    for (const [i, file] of files.entries()) {
      setUploadMsg(`Uploading ${i + 1} of ${files.length}: ${file.name}`);
      try {
        // 1. Fingerprint the original file (before resizing).
        const hash = await sha256Hex(file);

        // 2. Same file twice in this batch?
        const inBatch = seenInBatch.get(hash);
        if (inBatch) {
          duplicates.push(`${file.name} is the same file as ${inBatch} in this upload`);
          continue;
        }

        // 3. Already uploaded earlier?
        const existing = await sb.from("images").select("filename, active").eq("content_hash", hash).maybeSingle();
        if (existing.error) throw existing.error;
        if (existing.data) {
          duplicates.push(
            `${file.name} is already uploaded as ${existing.data.filename}` + (existing.data.active ? "" : " (hidden)"),
          );
          seenInBatch.set(hash, file.name);
          continue;
        }

        // 4. Upload and save. The database also refuses duplicates (unique fingerprint), as a safety net.
        const blob = await resizeImage(file);
        const path = `${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from("images").upload(path, blob, { contentType: "image/jpeg" });
        if (up.error) throw up.error;
        const ins = await sb.from("images").insert({ storage_path: path, filename: file.name, content_hash: hash });
        if (ins.error) {
          await sb.storage.from("images").remove([path]);
          if (ins.error.code === "23505") {
            duplicates.push(`${file.name} is already uploaded`);
            seenInBatch.set(hash, file.name);
            continue;
          }
          throw ins.error;
        }
        seenInBatch.set(hash, file.name);
        ok++;
      } catch (e) {
        console.error(file.name, e);
        failed.push(file.name);
      }
    }
    setBusy(false);
    setUploadMsg(
      `Uploaded ${ok} image${ok === 1 ? "" : "s"}.` +
        (duplicates.length ? ` Skipped ${duplicates.length} duplicate${duplicates.length === 1 ? "" : "s"}.` : "") +
        (failed.length ? ` Failed: ${failed.join(", ")}` : ""),
    );
    setUploadNotes(duplicates);
    if (input.current) input.current.value = "";
    load();
  };

  const toggle = async (row: Row) => {
    const sb = getSupabase();
    if (!sb) return;
    const { error } = await sb.from("images").update({ active: !row.active }).eq("id", row.id);
    if (error) alertInline(error.message);
    else setRows((rs) => rs?.map((r) => (r.id === row.id ? { ...r, active: !r.active } : r)) ?? null);
  };

  const alertInline = (msg: string) => setUploadMsg("Error: " + msg);

  const shown = (rows ?? []).filter((r) => (filter === "all" ? true : filter === "active" ? r.active : !r.active));
  const activeCount = (rows ?? []).filter((r) => r.active).length;

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          upload(e.dataTransfer.files);
        }}
        className={`mb-6 rounded-2xl border-2 border-dashed p-8 text-center ${
          over ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950" : "border-stone-300 bg-white dark:border-stone-700 dark:bg-stone-900"
        }`}
      >
        <p className="mb-3 text-stone-500">Drag room images here, or</p>
        <button
          onClick={() => input.current?.click()}
          disabled={busy}
          className="rounded-xl bg-emerald-700 px-5 py-2.5 font-semibold text-white disabled:opacity-50 dark:bg-emerald-400 dark:text-stone-900"
        >
          Choose images
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => e.target.files && upload(e.target.files)}
        />
        <p className="mt-2 text-xs text-stone-400">Images are resized to max 1600px before upload. New images go straight into rotation. Files already uploaded are skipped.</p>
        {uploadMsg && <p className="mt-3 text-sm">{uploadMsg}</p>}
        {uploadNotes.length > 0 && (
          <ul className="mx-auto mt-2 max-w-xl space-y-0.5 text-left text-xs text-amber-700 dark:text-amber-400">
            {uploadNotes.map((n, i) => (
              <li key={i}>• {n}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">
          <b className="text-stone-900 dark:text-stone-100">{rows?.length ?? "…"}</b> images ·{" "}
          <b className="text-stone-900 dark:text-stone-100">{activeCount}</b> shown to raters
        </p>
        {(["all", "active", "hidden"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-lg px-3 py-1 text-sm capitalize ${filter === f ? "bg-stone-200 dark:bg-stone-800" : "text-stone-500"}`}
          >
            {f}
          </button>
        ))}
      </div>

      {loadError && <p className="text-sm text-red-600">Couldn&apos;t load images: {loadError}</p>}
      {rows && !shown.length && <p className="text-sm text-stone-500">No images here yet.</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {shown.map((r) => (
          <div
            key={r.id}
            className={`overflow-hidden rounded-xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900 ${r.active ? "" : "opacity-50"}`}
          >
            <img src={imageUrl(r.storage_path)} alt="" loading="lazy" className="h-32 w-full bg-stone-200 object-cover dark:bg-stone-800" />
            <div className="p-2.5 text-xs">
              <p className="truncate font-medium" title={r.filename}>
                {r.filename}
              </p>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-stone-500">
                  {r.n_ratings} rating{r.n_ratings === 1 ? "" : "s"}
                </span>
                <button onClick={() => toggle(r)} className="rounded-md border border-stone-200 px-2 py-0.5 dark:border-stone-700">
                  {r.active ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
