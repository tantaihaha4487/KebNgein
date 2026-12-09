import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { CohortServiceError } from "@/lib/cohorts/service-error";

export async function authorizeSystemSuperAdmin(guard: typeof requireSuperAdmin = requireSuperAdmin) {
  try {
    return { admin: await guard(), response: null } as const;
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { admin: null, response: NextResponse.json({ error: error.message }, { status: error.status }) } as const;
    }
    throw error;
  }
}

export function systemServiceError(error: unknown): Response | null {
  if (error instanceof CohortServiceError) {
    return NextResponse.json(
      { error: error.message, ...(error.code ? { code: error.code } : {}) },
      { status: error.status },
    );
  }
  return null;
}
