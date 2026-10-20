export type ServiceErrorStatus = 400 | 404 | 409;

/** A user-facing business-rule failure from a cohort-scoped service. */
export class CohortServiceError extends Error {
  constructor(message: string, public readonly status: ServiceErrorStatus = 400) {
    super(message);
    this.name = "CohortServiceError";
  }
}
