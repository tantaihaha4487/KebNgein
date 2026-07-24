import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import type { GoogleProfile } from "next-auth/providers/google";
import { authConfig } from "@/lib/auth/auth.config";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { UBU_EMAIL_DOMAIN } from "@/lib/constants";
import { validateUbuGoogleSignIn } from "@/lib/auth/validate-ubu-email";

function getAdminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  ...authConfig,
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_CLIENT_ID,
      clientSecret: process.env.AUTH_GOOGLE_CLIENT_SECRET,
      authorization: {
        params: {
          hd: UBU_EMAIL_DOMAIN,
          prompt: "select_account",
        },
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return false;

      const googleProfile = profile as GoogleProfile | undefined;
      if (!googleProfile) return "/auth/error?error=InvalidDomain";

      const validation = validateUbuGoogleSignIn({
        email: googleProfile.email,
        email_verified: googleProfile.email_verified,
      });
      if (!validation.ok) {
        return validation.reason === "not-verified"
          ? "/auth/error?error=EmailNotVerified"
          : "/auth/error?error=InvalidDomain";
      }

      const email = googleProfile.email.toLowerCase();
      await dbConnect();
      const adminEmails = getAdminEmails();
      const isBootstrapAdmin = adminEmails.has(email);

      await UserModel.findOneAndUpdate(
        { googleId: account.providerAccountId },
        {
          $set: {
            email,
            emailVerified: true,
            name: googleProfile.name,
            image: googleProfile.picture,
            lastLoginAt: new Date(),
          },
          $setOnInsert: {
            googleId: account.providerAccountId,
            role: isBootstrapAdmin ? "admin" : "member",
            status: "onboarding",
          },
        },
        { upsert: true, returnDocument: "after" }
      );

      return true;
    },
    async jwt({ token, account, trigger }) {
      // Only hit the DB on initial sign-in (account present) or an explicit
      // session.update() call (used after onboarding/admin-approval transitions).
      // Otherwise reuse the cached claims already on the token.
      if (!account && trigger !== "update") return token;

      await dbConnect();
      const dbUser = await UserModel.findOne(
        account ? { googleId: account.providerAccountId } : { _id: token.uid }
      ).lean();

      if (dbUser) {
        token.uid = String(dbUser._id);
        token.role = dbUser.role;
        token.status = dbUser.status;
        token.studentRecordId = dbUser.studentRecordId
          ? String(dbUser.studentRecordId)
          : null;
      }

      return token;
    },
    // `session` callback (token -> session.user field copy) lives in
    // authConfig.callbacks, spread in above — shared with middleware's
    // edge instance so both see the same role/status/studentRecordId.
  },
});
