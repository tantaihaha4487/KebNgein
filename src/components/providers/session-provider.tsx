"use client";

import type { Session } from "next-auth";
import { SessionProvider as NextAuthSessionProvider } from "next-auth/react";

/**
 * Client-side session context, needed only so components can call
 * useSession().update() to refresh a stale JWT after a status/role change
 * (see AGENTS.md "Auth.js v5 gotchas") — the server still re-derives the
 * session from the cookie on every request regardless of this provider.
 */
export function SessionProvider({
  children,
  session,
}: {
  children: React.ReactNode;
  session: Session | null;
}) {
  return (
    <NextAuthSessionProvider session={session} refetchOnWindowFocus={false}>
      {children}
    </NextAuthSessionProvider>
  );
}
