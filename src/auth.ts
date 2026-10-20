import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import type { GoogleProfile } from "next-auth/providers/google";
import { authConfig } from "@/lib/auth/auth.config";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { UBU_EMAIL_DOMAIN } from "@/lib/constants";
import { validateUbuGoogleSignIn } from "@/lib/auth/validate-ubu-email";
import { classifySignInFailure } from "@/lib/auth/sign-in-failure";
import { syncSuperAdminFlags } from "@/lib/auth/super-admin-sync";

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
      // A missing OAuth profile is our problem, not a wrong-domain account.
      if (!googleProfile) return "/auth/error?error=ServerError";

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

      // Never let this callback throw: Auth.js turns any throw here into
      // `AccessDenied`, which the error page cannot distinguish from a genuine
      // wrong-domain rejection — a DB outage would tell a valid @ubu.ac.th user
      // their email was wrong. Returning a redirect string keeps the real reason.
      try {
        await dbConnect();
        const adminEmails = getAdminEmails();

        // Prefer the Google subject as the durable identity, but adopt an
        // unclaimed legacy row by its already-verified email. This is needed
        // when a local database was created by the earlier prototype, which
        // stored email/role/status but did not have googleId yet. A row that
        // already belongs to another Google subject remains a hard conflict.
        const [userByEmail, userByGoogleId] = await Promise.all([
          UserModel.findOne({ email }).select("_id googleId isSuperAdmin superAdminSource").lean(),
          UserModel.findOne({ googleId: account.providerAccountId }).select("_id email isSuperAdmin superAdminSource").lean(),
        ]);

        if (
          userByEmail &&
          typeof userByEmail.googleId === "string" &&
          userByEmail.googleId !== account.providerAccountId
        ) {
          return "/auth/error?error=AccountEmailConflict";
        }

        if (
          userByEmail &&
          userByGoogleId &&
          String(userByEmail._id) !== String(userByGoogleId._id)
        ) {
          return "/auth/error?error=AccountEmailConflict";
        }

        const existingUser = userByEmail ?? userByGoogleId;
        const userFilter = existingUser
          ? {
              _id: existingUser._id,
              ...(userByEmail && typeof userByEmail.googleId !== "string"
                ? {
                    $or: [
                      { googleId: { $exists: false } },
                      { googleId: null },
                      { googleId: account.providerAccountId },
                    ],
                  }
                : {}),
            }
          : { googleId: account.providerAccountId };

        const existingUserFlags = existingUser ?? { isSuperAdmin: false, superAdminSource: null };
        const flags = syncSuperAdminFlags(email, {
          isSuperAdmin: Boolean(existingUserFlags.isSuperAdmin),
          superAdminSource: existingUserFlags.superAdminSource ?? null,
        }, adminEmails);
        const updatedUser = await UserModel.findOneAndUpdate(
          userFilter,
          {
            $set: {
              googleId: account.providerAccountId,
              email,
              emailVerified: true,
              name: googleProfile.name,
              image: googleProfile.picture,
              lastLoginAt: new Date(),
              ...flags,
            },
            $setOnInsert: {
              status: "onboarding",
            },
          },
          { upsert: !existingUser, returnDocument: "after", runValidators: true }
        );

        // A concurrent sign-in may have claimed an unclaimed legacy row
        // between the read above and this conditional update.
        if (!updatedUser) return "/auth/error?error=AccountEmailConflict";
      } catch (err) {
        const failure = classifySignInFailure(err);
        if (failure === "AccountEmailConflict") {
          console.warn("[auth] sign-in account email conflict", { email });
        } else {
          console.error("[auth] sign-in user upsert failed", err);
        }
        return `/auth/error?error=${failure}`;
      }

      return true;
    },
    async jwt({ token, account }) {
      // Re-read role/status/cohort claims on every Node-side call, not just sign-in/update().
      // Auth.js re-issues the cookie on every GET /api/auth/session and the last
      // response to land wins — so a session refetch racing a route handler's
      // unstable_update({}) used to put the pre-transition claims back. Reading
      // the DB each time makes any stale cookie repair itself on the next call.
      // Middleware's edge instance has no jwt callback and still sees the cookie
      // as-is; see /api/auth/refresh for the redirect that bridges the two.
      if (!account && !token.uid) return token;

      await dbConnect();
      let dbUser = await UserModel.findOne(
        account ? { googleId: account.providerAccountId } : { _id: token.uid }
      ).lean();

      if (dbUser) {
        const flags = syncSuperAdminFlags(dbUser.email, {
          isSuperAdmin: dbUser.isSuperAdmin,
          superAdminSource: dbUser.superAdminSource ?? null,
        }, getAdminEmails());
        if (flags.isSuperAdmin !== dbUser.isSuperAdmin || flags.superAdminSource !== dbUser.superAdminSource) {
          dbUser = await UserModel.findByIdAndUpdate(dbUser._id, { $set: flags }, { returnDocument: "after" }).lean() ?? dbUser;
        }
        token.uid = String(dbUser._id);
        token.isSuperAdmin = Boolean(dbUser.isSuperAdmin);
        token.isGroupAdmin = Boolean(dbUser.isGroupAdmin);
        token.groupId = dbUser.groupId ? String(dbUser.groupId) : null;
        token.role = dbUser.isSuperAdmin || dbUser.isGroupAdmin ? "admin" : "member";
        token.status = dbUser.status;
        token.studentRecordId = dbUser.studentRecordId
          ? String(dbUser.studentRecordId)
          : null;
      }

      return token;
    },
    // Session claims are copied from the JWT in authConfig.callbacks for middleware too.
  },
});
