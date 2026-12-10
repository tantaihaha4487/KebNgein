export type ServiceErrorStatus = 400 | 404 | 409;

/** A user-facing business-rule failure from a cohort-scoped service. */
export class CohortServiceError extends Error {
  constructor(
    message: string,
    public readonly status: ServiceErrorStatus = 400,
    /** Machine-readable reason a client can branch on, e.g. PAYMENT_DESTINATION_CHANGED. */
    public readonly code?: string,
  ) {
    super(message);
    this.name = "CohortServiceError";
  }
}
