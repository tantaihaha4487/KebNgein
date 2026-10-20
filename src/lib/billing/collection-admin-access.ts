import { isBatchLocked } from "@/lib/batches/create-batch";
import type { CollectionDoc } from "@/lib/db/models/collection.model";

/** Group admins cannot mutate a collection produced by a cross-cohort batch. */
export function collectionMutationAccessStatus(
  collection: Pick<CollectionDoc, "batchId">,
  isSuperAdmin: boolean
): 200 | 403 {
  return isBatchLocked(collection) && !isSuperAdmin ? 403 : 200;
}
