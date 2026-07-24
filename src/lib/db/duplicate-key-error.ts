/** True for a MongoDB E11000 unique-index violation, however Mongoose/the driver wraps it. */
export function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: number }).code === 11000;
}
