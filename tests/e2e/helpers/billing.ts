import { connectE2eDb } from "./db";
import { UserModel, StudentRecordModel, BillingCycleModel, CollectionModel, PaymentModel, MemberBalanceLedgerModel } from "@/lib/db/models";

export async function setUserBalance(email: string, balanceSatang: number): Promise<void> {
  await connectE2eDb();
  await UserModel.updateOne({ email: email.toLowerCase() }, { $set: { balanceSatang } });
}

/**
 * Creates an active, linked, billable member directly via DB — deliberately
 * NOT via loginAs/mock-login, since that mints a session cookie on the
 * caller's BrowserContext and would silently replace an already-logged-in
 * admin's session if both share the same context.
 */
export async function createActiveLinkedMember(input: {
  email: string;
  name: string;
  studentRecordId: string;
}): Promise<void> {
  await connectE2eDb();
  const record = await StudentRecordModel.findById(input.studentRecordId, { groupId: 1 }).lean();
  if (!record?.groupId) throw new Error(`Student record ${input.studentRecordId} has no cohort`);
  await UserModel.create({
    googleId: `mock-${input.email.toLowerCase()}`,
    email: input.email.toLowerCase(),
    name: input.name,
    groupId: record.groupId,
    status: "active",
    studentRecordId: input.studentRecordId,
    emailVerified: true,
    isMockUser: true,
  });
}

/** Removes a mock user created for collection-eligibility fixtures, so it doesn't linger in the shared eligible-member pool. */
export async function deleteMockUser(email: string): Promise<void> {
  await connectE2eDb();
  const user = await UserModel.findOneAndDelete({ email: email.toLowerCase(), isMockUser: true });
  if (user) {
    await MemberBalanceLedgerModel.deleteMany({ userId: user._id });
  }
}

export async function deleteBillingCycle(name: string): Promise<void> {
  await connectE2eDb();
  await BillingCycleModel.deleteMany({ name });
}

export async function deleteCollectionsByTitle(title: string): Promise<void> {
  await connectE2eDb();
  const collections = await CollectionModel.find({ title }).select("_id").lean();
  const ids = collections.map((c) => c._id);
  if (ids.length === 0) return;
  await PaymentModel.deleteMany({ collectionId: { $in: ids } });
  await CollectionModel.deleteMany({ _id: { $in: ids } });
}
