import { adminRolesIndexMessages as messages } from "@/i18n/messages/th/admin/admin-roles";
import { formatMessage } from "@/i18n/format-message";

import { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import type { StudentRecordDoc } from "@/lib/db/models/student-record.model";
import { writeAuditLog } from "@/lib/audit/log";
import { UBU_EMAIL_DOMAIN } from "@/lib/constants";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import type { ServiceActor } from "@/lib/cohorts/service-types";

function asObjectId(id: string, label: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new CohortServiceError(formatMessage(messages.notFoundError, { label: `${label}` }), 404);
  return new Types.ObjectId(id);
}

export async function appointSuperAdmin(targetUserId: string, actor: ServiceActor) {
  await dbConnect();
  const id = asObjectId(targetUserId, messages.id);
  const target = await UserModel.findOneAndUpdate(
    {
      _id: id,
      status: "active",
      emailVerified: true,
      email: { $regex: new RegExp(`@${UBU_EMAIL_DOMAIN.replaceAll(".", "\\.")}$`, "i") },
      isSuperAdmin: { $ne: true },
    },
    { $set: { isSuperAdmin: true, superAdminSource: "ui" } },
    { returnDocument: "after" }
  ).lean();
  if (!target) {
    const existing = await UserModel.findById(id).lean();
    if (!existing) throw new CohortServiceError(messages.notFoundError2, 404);
    if (existing.isSuperAdmin) throw new CohortServiceError(messages.error, 409);
    if (existing.status !== "active") throw new CohortServiceError(messages.error2, 409);
    if (!existing.emailVerified || !existing.email.toLowerCase().endsWith(`@${UBU_EMAIL_DOMAIN}`)) {
      throw new CohortServiceError(formatMessage(messages.error3, { UBU_EMAIL_DOMAIN: `${UBU_EMAIL_DOMAIN}` }), 409);
    }
    throw new CohortServiceError(messages.unableError, 409);
  }

  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: null,
    category: "cohort",
    action: "super_admin_appointed",
    entityType: "user",
    entityId: target._id,
    metadata: { email: target.email, source: "ui" },
  });
  return target;
}

export async function demoteSuperAdmin(targetUserId: string, actor: ServiceActor) {
  await dbConnect();
  const id = asObjectId(targetUserId, messages.id);
  if (String(id) === actor.id) throw new CohortServiceError(messages.unableError2, 409);

  const before = await UserModel.findById(id, { isSuperAdmin: 1, superAdminSource: 1, status: 1 }).lean();
  if (!before) throw new CohortServiceError(messages.notFoundError2, 404);
  if (!before.isSuperAdmin) throw new CohortServiceError(messages.error4, 409);
  if (before.superAdminSource === "env") {
    throw new CohortServiceError(messages.error5, 409);
  }
  if (before.superAdminSource !== "ui") {
    throw new CohortServiceError(messages.unableError3, 409);
  }

  // Each target update is a compare-and-set. If two different targets are the
  // last two active Super admins, both may tentatively demote; recounting then
  // restores every operation that observed zero survivors. At most one caller
  // can finish successfully, and every interleaving leaves an active Super admin.
  const demoted = await UserModel.findOneAndUpdate(
    { _id: id, isSuperAdmin: true, superAdminSource: "ui" },
    { $set: { isSuperAdmin: false, superAdminSource: null } },
    { returnDocument: "after" }
  ).lean();
  if (!demoted) throw new CohortServiceError(messages.error6, 409);

  const remaining = await UserModel.countDocuments({
    status: "active",
    isSuperAdmin: true,
    superAdminSource: { $in: ["env", "ui"] },
  });
  if (remaining === 0) {
    await UserModel.updateOne(
      { _id: id, isSuperAdmin: false, superAdminSource: null },
      { $set: { isSuperAdmin: true, superAdminSource: "ui" } }
    );
    throw new CohortServiceError(messages.requiredError, 409);
  }

  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: null,
    category: "cohort",
    action: "super_admin_demoted",
    entityType: "user",
    entityId: id,
    metadata: { email: demoted.email, source: "ui", remainingActiveSuperAdmins: remaining },
  });
  return demoted;
}

export async function setGroupAdmin(
  targetUserId: string,
  enabled: boolean,
  actor: ServiceActor,
  expectedGroupId?: Types.ObjectId,
) {
  if (typeof enabled !== "boolean") throw new CohortServiceError(messages.error7);
  await dbConnect();
  const id = asObjectId(targetUserId, messages.id);
  const target = await UserModel.findOne({ _id: id, ...(expectedGroupId ? { groupId: expectedGroupId } : {}) }, {
    status: 1, studentRecordId: 1, groupId: 1, isGroupAdmin: 1, email: 1,
  }).lean();
  if (!target) throw new CohortServiceError(messages.notFoundError2, 404);
  if (enabled) {
    if (target.status !== "active" || !target.studentRecordId || !target.groupId) {
      throw new CohortServiceError(messages.error8, 409);
    }
    const studentRecord = await StudentRecordModel.exists({
      _id: target.studentRecordId,
      linkedUserId: target._id,
      groupId: target.groupId,
      status: { $ne: "disabled" },
    });
    if (!studentRecord) throw new CohortServiceError(messages.error9, 409);
  }
  const groupId = target.groupId ?? null;
  const cohort = groupId ? await CohortGroupModel.findById(groupId, { status: 1 }).lean() : null;
  if (enabled && !cohort) throw new CohortServiceError(messages.notFoundError3, 404);
  if (Boolean(target.isGroupAdmin) === enabled) return target;

  const updated = await UserModel.findOneAndUpdate(
    {
      _id: id,
      groupId,
      ...(enabled
        ? { status: "active", studentRecordId: target.studentRecordId, isGroupAdmin: { $ne: true } }
        : { isGroupAdmin: true }),
    },
    { $set: { isGroupAdmin: enabled } },
    { returnDocument: "after" }
  ).lean();
  if (!updated) throw new CohortServiceError(messages.error10, 409);

  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId,
    category: "cohort",
    action: enabled ? "group_admin_appointed" : "group_admin_removed",
    entityType: "user",
    entityId: updated._id,
    metadata: { email: updated.email, enabled, groupId: groupId && String(groupId), cohortStatus: cohort?.status ?? null },
  });
  return updated;
}

export async function listSuperAdmins() {
  await dbConnect();
  return UserModel.find({ isSuperAdmin: true })
    .select("email name status superAdminSource emailVerified")
    .sort({ email: 1 })
    .lean();
}

export async function listGroupAdmins(groupId: string) {
  await dbConnect();
  const id = asObjectId(groupId, messages.cohort);
  return UserModel.find({ groupId: id, isGroupAdmin: true })
    .select("email name status studentRecordId groupId")
    .sort({ email: 1 })
    .lean();
}

export async function listGroupAdminMembers(groupId: string) {
  const id = asObjectId(groupId, messages.cohort);
  await dbConnect();
  type Roster = Pick<StudentRecordDoc, "studentId" | "fullName" | "status" | "linkedUserId">;
  const users = await UserModel.find({
    groupId: id,
    $or: [{ isGroupAdmin: true }, { status: "active", studentRecordId: { $ne: null } }],
  })
    .select("name email status isGroupAdmin studentRecordId")
    .populate<{ studentRecordId: Roster | null }>({
      path: "studentRecordId",
      model: StudentRecordModel,
      match: { groupId: id },
      select: "studentId fullName status linkedUserId",
    })
    .sort({ name: 1, email: 1 })
    .lean();

  return users.flatMap((user) => {
    const record = user.studentRecordId;
    const isGroupAdmin = Boolean(user.isGroupAdmin);
    const canAppoint = user.status === "active" && Boolean(
      record && record.status !== "disabled" && record.linkedUserId?.equals(user._id)
    );
    if (!isGroupAdmin && !canAppoint) return [];
    return [{
      id: String(user._id),
      name: user.name,
      email: user.email,
      isGroupAdmin,
      canAppoint,
      student: record ? { studentId: record.studentId, fullName: record.fullName, status: record.status } : null,
    }];
  });
}
