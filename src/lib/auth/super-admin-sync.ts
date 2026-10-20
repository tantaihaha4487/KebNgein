import type { SuperAdminSource } from "@/lib/constants";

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
