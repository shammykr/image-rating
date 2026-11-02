"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import Notice, { ConfigError } from "@/components/Notice";
import { useAuth } from "@/lib/useAuth";

/** Renders children only for admins. The database enforces this too; this just shows a friendly message. */
export default function AdminGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!auth.loading && !auth.session && !auth.configError) router.replace("/");
  }, [auth.loading, auth.session, auth.configError, router]);

  let body: ReactNode;
  if (auth.configError) body = <ConfigError />;
  else if (auth.loading || !auth.session) body = <Notice title="Loading…" />;
  else if (!auth.isAdmin)
    body = (
      <Notice title="Admins only">
        This page is only for the site owner. Signed in as {auth.session.user.email}.
      </Notice>
    );
  else body = children;

  return (
    <>
      <Header auth={auth} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{body}</main>
    </>
  );
}
