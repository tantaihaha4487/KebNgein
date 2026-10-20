export type AdminScope =
  | { kind: "system" }
  | { kind: "cohort"; cohortCode: string; label: string; status: "active" | "archived" };
