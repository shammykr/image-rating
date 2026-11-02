"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { getSupabase } from "./supabase";

export type AuthState = {
  loading: boolean;
  session: Session | null;
  isAdmin: boolean;
  configError: boolean;
};

export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(() => {
    const configured = !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    return { loading: configured, session: null, isAdmin: false, configError: !configured };
  });

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    let alive = true;

    const apply = async (session: Session | null) => {
      let isAdmin = false;
      if (session) {
        const { data } = await sb.rpc("is_admin");
        isAdmin = data === true;
      }
      if (alive) setState({ loading: false, session, isAdmin, configError: false });
    };

    sb.auth.getSession().then(({ data }) => apply(data.session));
    // Don't call Supabase directly inside this callback (it can deadlock); defer it.
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => apply(session), 0);
    });

    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return state;
}

export async function signInWithGoogle() {
  const sb = getSupabase();
  if (!sb) return;
  await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/rate` },
  });
}

export async function signOut() {
  await getSupabase()?.auth.signOut();
}

/** Instagram, Facebook, Snapchat, etc. open links in their own browser, where Google blocks sign-in. */
export function isInAppBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Instagram|FBAN|FBAV|FB_IAB|Snapchat|LinkedInApp|Line\/|MicroMessenger|musical_ly|TikTok|BytedanceWebview|Twitter/i.test(
    navigator.userAgent,
  );
}
