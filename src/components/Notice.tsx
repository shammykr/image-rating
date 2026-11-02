import type { ReactNode } from "react";

export default function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-stone-200 bg-white p-8 text-center dark:border-stone-800 dark:bg-stone-900">
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      {children && <div className="text-stone-500 dark:text-stone-400">{children}</div>}
    </div>
  );
}

export function ConfigError() {
  return (
    <Notice title="Site not configured">
      Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> (see the README), then redeploy.
    </Notice>
  );
}
