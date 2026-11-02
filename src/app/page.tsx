"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import { ConfigError } from "@/components/Notice";
import { isInAppBrowser, signInWithGoogle, useAuth } from "@/lib/useAuth";
import { QUESTION, SCALE } from "@/lib/scale";

export default function Home() {
  const auth = useAuth();
  const router = useRouter();
  const inApp = useSyncExternalStore(
    () => () => {},
    () => isInAppBrowser(),
    () => false,
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!auth.loading && auth.session) router.replace("/rate");
  }, [auth.loading, auth.session, router]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
    } catch {
      /* ignore */
    }
  };

  return (
    <>
      <Header auth={auth} />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        {auth.configError ? (
          <ConfigError />
        ) : (
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 shadow-sm dark:border-stone-800 dark:bg-stone-900">
            <h1 className="text-2xl font-bold tracking-tight">Help rate interior designs</h1>
            <p className="mt-2 text-stone-500 dark:text-stone-400">
              You&apos;ll see one room at a time and answer one question:
            </p>
            <p className="mt-4 font-semibold">{QUESTION}</p>
            <div className="mt-2 grid grid-cols-5 gap-1.5 text-center text-xs">
              {SCALE.map((s) => (
                <div key={s.value} className="rounded-lg border border-stone-200 px-1 py-1.5 dark:border-stone-700">
                  <div className="text-base font-semibold">{s.value}</div>
                  <div className="text-stone-500 dark:text-stone-400">{s.label}</div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-stone-500 dark:text-stone-400">
              Rate as many as you like. Your progress is saved, so you can stop anytime and continue later on any device.
            </p>

            {inApp && (
              <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                <p className="font-semibold">Open this page in Chrome or Safari</p>
                <p className="mt-1">
                  Google sign-in doesn&apos;t work inside this app&apos;s built-in browser. Tap the ⋯ menu and choose
                  &ldquo;Open in browser&rdquo;, or copy the link.
                </p>
                <button onClick={copyLink} className="mt-3 rounded-lg border border-amber-400 px-3 py-1.5 font-medium">
                  {copied ? "Link copied" : "Copy link"}
                </button>
              </div>
            )}

            <button
              onClick={signInWithGoogle}
              disabled={auth.loading}
              className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl bg-stone-900 px-4 py-3 font-semibold text-white hover:bg-stone-800 disabled:opacity-50 dark:bg-white dark:text-stone-900 dark:hover:bg-stone-200"
            >
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
              </svg>
              Sign in with Google
            </button>
            <p className="mt-3 text-center text-xs text-stone-400">
              We only use your Google account to remember which images you&apos;ve rated.
            </p>
          </div>
        )}
      </main>
    </>
  );
}
