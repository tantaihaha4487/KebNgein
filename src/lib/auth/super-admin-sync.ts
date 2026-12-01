import type { Types } from "mongoose";
import type { SuperAdminSource } from "@/lib/constants";
import { UserModel, type UserDoc } from "@/lib/db/models/user.model";

export function getAdminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

export type SuperAdminFlags = {
  isSuperAdmin: boolean;
  superAdminSource: SuperAdminSource | null;
};

/** Mirrors ADMIN_EMAILS while preserving UI appointments. */
export function syncSuperAdminFlags(
  email: string,
  current: SuperAdminFlags,
  adminEmails: ReadonlySet<string>
): SuperAdminFlags {
  if (current.superAdminSource === "ui") return current;
  if (adminEmails.has(email.trim().toLowerCase())) {
    return { isSuperAdmin: true, superAdminSource: "env" };
  }
  if (current.superAdminSource === "env") {
    return { isSuperAdmin: false, superAdminSource: null };
  }
  return current;
}

type StoredUser = UserDoc & { _id: Types.ObjectId };

export async function reconcileEnvironmentSuperAdmin(user: StoredUser, adminEmails: ReadonlySet<string>) {
  const current = {
    isSuperAdmin: Boolean(user.isSuperAdmin),
    superAdminSource: user.superAdminSource ?? null,
  };
  const flags = syncSuperAdminFlags(user.email, current, adminEmails);
  if (flags.isSuperAdmin === current.isSuperAdmin && flags.superAdminSource === current.superAdminSource) {
    return user;
  }

  const updated = await UserModel.findOneAndUpdate(
    {
      _id: user._id,
      email: user.email,
      // A null MongoDB equality also matches fields omitted from legacy users.
      isSuperAdmin: user.isSuperAdmin ?? null,
      superAdminSource: current.superAdminSource,
    },
    { $set: flags },
    { returnDocument: "after" }
  ).lean();
  // A competing update won. Use its live claims and leave its role intact.
  return updated ?? UserModel.findById(user._id).lean();
}
