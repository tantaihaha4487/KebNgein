import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth/auth.config";

// Edge-safe (JWT-claims-only, no Mongoose). This is UX routing, NOT the security
// boundary — every server component/route handler still calls
// requireAnyAdmin()/requireActiveMember() from src/lib/auth/session.ts.
const { auth } = NextAuth(authConfig);

export function middleware(request: Parameters<typeof auth>[0]) {
  return auth(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icon.png|apple-icon.png|icons/|fonts/).*)",
  ],
};
