/** Existing payment rows predate mutationRevision. Every state mutation advances it. */
export function paymentRevisionFilter(revision: number) {
  return revision === 0
    ? { $or: [{ mutationRevision: 0 }, { mutationRevision: { $exists: false } }] }
    : { mutationRevision: revision };
}
