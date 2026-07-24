import { UBU_EMAIL_DOMAIN } from "@/lib/constants";

export type UbuEmailValidation =
  | { ok: true }
  | { ok: false; reason: "not-verified" | "wrong-domain" };

/**
 * Backend re-validation of Google sign-in eligibility. Google's `hd=ubu.ac.th`
 * param is only a UI hint — this is the actual enforcement, called from the
 * signIn callback in src/auth.ts regardless of what the OAuth consent screen showed.
 */
export function validateUbuGoogleSignIn(profile: {
  email?: string | null;
  email_verified?: boolean;
}): UbuEmailValidation {
  if (!profile.email_verified) return { ok: false, reason: "not-verified" };

  const email = (profile.email ?? "").toLowerCase();
  if (!email.endsWith(`@${UBU_EMAIL_DOMAIN}`)) {
    return { ok: false, reason: "wrong-domain" };
  }

  return { ok: true };
}
