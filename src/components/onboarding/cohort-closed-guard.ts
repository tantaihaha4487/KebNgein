import type { UserStatus } from "@/lib/constants";

export type CohortClosedPageDecision = "sign-in" | "active-home" | "show";

export function getCohortClosedPageDecision(status: UserStatus | null): CohortClosedPageDecision {
  if (status === null) return "sign-in";
  return status === "active" ? "active-home" : "show";
}
