"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { AuthState } from "@/lib/useAuth";
import { signOut } from "@/lib/useAuth";

export default function Header({ auth }: { auth: AuthState }) {
  const path = usePathname();
  const router = useRouter();
  const link = (href: string, label: string) => (
    <Link
      href={href}
      className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-medium sm:px-3 ${
        path === href ? "bg-stone-200 text-stone-900 dark:bg-stone-800 dark:text-stone-100" : "text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <header className="sticky top-0 z-10 border-b border-stone-200 bg-white/90 backdrop-blur dark:border-stone-800 dark:bg-stone-950/90">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
        <Link href="/" className="mr-auto shrink-0 whitespace-nowrap text-base font-bold tracking-tight">
          <span className="hidden sm:inline">Interior </span>Image Rating
        </Link>
        {auth.session && (
          <nav className="-mr-2 flex min-w-0 items-center gap-1 overflow-x-auto pr-2 [scrollbar-width:none] sm:gap-2">
            {link("/rate", "Rate")}
            {link("/leaderboard", "Leaderboard")}
            {auth.isAdmin && link("/admin", "Images")}
            {auth.isAdmin && link("/admin/results", "Results")}
            {auth.isAdmin && link("/admin/raters", "Raters")}
            <button
              onClick={async () => {
                await signOut();
                router.replace("/");
              }}
              className="ml-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm text-stone-500 sm:ml-2 sm:px-3 hover:text-stone-900 dark:hover:text-stone-100"
              title={auth.session.user.email ?? ""}
            >
              Sign out
            </button>
          </nav>
        )}
      </div>
    </header>
  );
}
