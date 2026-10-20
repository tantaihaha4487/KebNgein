import { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { UBU_EMAIL_DOMAIN } from "@/lib/constants";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import type { ServiceActor } from "@/lib/cohorts/service-types";

function asObjectId(id: string, label: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new CohortServiceError(`ไม่พบ${label}`, 404);
  return new Types.ObjectId(id);
}

export async function appointSuperAdmin(targetUserId: string, actor: ServiceActor) {
  await dbConnect();
  const id = asObjectId(targetUserId, "ผู้ใช้");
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
    if (!existing) throw new CohortServiceError("ไม่พบผู้ใช้", 404);
    if (existing.isSuperAdmin) throw new CohortServiceError("ผู้ใช้นี้เป็น Super admin อยู่แล้ว", 409);
    if (existing.status !== "active") throw new CohortServiceError("แต่งตั้งได้เฉพาะบัญชีที่เปิดใช้งานแล้ว", 409);
    if (!existing.emailVerified || !existing.email.toLowerCase().endsWith(`@${UBU_EMAIL_DOMAIN}`)) {
      throw new CohortServiceError(`ผู้ใช้ต้องยืนยันอีเมล @${UBU_EMAIL_DOMAIN} แล้ว`, 409);
    }
    throw new CohortServiceError("ไม่สามารถแต่งตั้ง Super admin ได้", 409);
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
  const id = asObjectId(targetUserId, "ผู้ใช้");
  if (String(id) === actor.id) throw new CohortServiceError("ไม่สามารถลดสิทธิ์ Super admin ของตนเองได้", 409);

  const before = await UserModel.findById(id, { isSuperAdmin: 1, superAdminSource: 1, status: 1 }).lean();
  if (!before) throw new CohortServiceError("ไม่พบผู้ใช้", 404);
  if (!before.isSuperAdmin) throw new CohortServiceError("ผู้ใช้นี้ไม่ได้เป็น Super admin", 409);
  if (before.superAdminSource === "env") {
    throw new CohortServiceError("Super admin จาก ADMIN_EMAILS ต้องนำอีเมลออกจากตัวแปรสภาพแวดล้อม", 409);
  }
  if (before.superAdminSource !== "ui") {
    throw new CohortServiceError("ไม่สามารถลดสิทธิ์ Super admin รายนี้ได้", 409);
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
  if (!demoted) throw new CohortServiceError("สิทธิ์ Super admin เปลี่ยนไปแล้ว กรุณาโหลดข้อมูลใหม่", 409);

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
    throw new CohortServiceError("ต้องเหลือ Super admin ที่ใช้งานได้อย่างน้อย 1 บัญชี", 409);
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

export async function setGroupAdmin(targetUserId: string, enabled: boolean, actor: ServiceActor) {
  if (typeof enabled !== "boolean") throw new CohortServiceError("สถานะ Group admin ไม่ถูกต้อง");
  await dbConnect();
  const id = asObjectId(targetUserId, "ผู้ใช้");
  const target = await UserModel.findById(id, {
    status: 1, studentRecordId: 1, groupId: 1, isGroupAdmin: 1, email: 1,
  }).lean();
  if (!target) throw new CohortServiceError("ไม่พบผู้ใช้", 404);
  if (target.status !== "active" || !target.studentRecordId || !target.groupId) {
    throw new CohortServiceError("Group admin ต้องเป็นสมาชิกที่ใช้งานอยู่และสังกัดรุ่น", 409);
  }
  const studentRecord = await StudentRecordModel.findOne({
    _id: target.studentRecordId,
    linkedUserId: target._id,
    groupId: target.groupId,
    status: { $ne: "disabled" },
  }, { _id: 1 }).lean();
  if (!studentRecord) throw new CohortServiceError("Group admin ต้องมีระเบียนนักศึกษาที่เชื่อมกับรุ่นเดียวกัน", 409);
  const cohort = await CohortGroupModel.findById(target.groupId, { status: 1 }).lean();
  if (!cohort) throw new CohortServiceError("ไม่พบรุ่นของสมาชิก", 404);
  if (target.isGroupAdmin === enabled) return target;

  const updated = await UserModel.findOneAndUpdate(
    {
      _id: id,
      status: "active",
      studentRecordId: target.studentRecordId,
      groupId: target.groupId,
      isGroupAdmin: !enabled,
    },
    { $set: { isGroupAdmin: enabled } },
    { returnDocument: "after" }
  ).lean();
  if (!updated) throw new CohortServiceError("ข้อมูลสมาชิกเปลี่ยนไประหว่างดำเนินการ กรุณาลองอีกครั้ง", 409);

  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: target.groupId,
    category: "cohort",
    action: enabled ? "group_admin_appointed" : "group_admin_removed",
    entityType: "user",
    entityId: updated._id,
    metadata: { email: updated.email, enabled, groupId: String(target.groupId), cohortStatus: cohort.status },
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
  const id = asObjectId(groupId, "รุ่น");
  return UserModel.find({ groupId: id, isGroupAdmin: true })
    .select("email name status studentRecordId groupId")
    .sort({ email: 1 })
    .lean();
}
