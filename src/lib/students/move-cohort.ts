import { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, CohortGroupModel, PaymentModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { deriveCohortCode } from "@/lib/cohorts";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import type { ServiceActor } from "@/lib/cohorts/service-types";

const OPEN_PAYMENT_STATUSES = ["unpaid", "rejected", "pending_review"] as const;

/** Collections this user was billed in that are now cancelled — their payments are frozen, not open. */
async function cancelledCollectionIds(userId: Types.ObjectId | string): Promise<Types.ObjectId[]> {
  const collectionIds = await PaymentModel.distinct("collectionId", { userId, status: { $in: OPEN_PAYMENT_STATUSES } });
  if (collectionIds.length === 0) return [];
  return CollectionModel.distinct("_id", { _id: { $in: collectionIds }, status: "cancelled" }) as Promise<Types.ObjectId[]>;
}

export type MovePaymentBlocker = {
  paymentId: string;
  collectionTitle: string;
  status: (typeof OPEN_PAYMENT_STATUSES)[number];
};

export type MoveStudentPreview = {
  allowed: boolean;
  blockers: {
    balanceSatang: number;
    openPayments: MovePaymentBlocker[];
  };
};

async function getPreview(studentRecordId: string, targetGroupId: string): Promise<MoveStudentPreview> {
  if (!Types.ObjectId.isValid(studentRecordId)) throw new CohortServiceError("ไม่พบระเบียนนักศึกษา", 404);
  if (!Types.ObjectId.isValid(targetGroupId)) throw new CohortServiceError("ไม่พบรุ่นปลายทาง", 404);
  await dbConnect();

  const [record, target] = await Promise.all([
    StudentRecordModel.findById(studentRecordId, { linkedUserId: 1, groupId: 1 }).lean(),
    CohortGroupModel.findOne({ _id: new Types.ObjectId(targetGroupId), status: "active" }, { _id: 1 }).lean(),
  ]);
  if (!record) throw new CohortServiceError("ไม่พบระเบียนนักศึกษา", 404);
  if (!target) throw new CohortServiceError("รุ่นปลายทางไม่มีอยู่หรือถูกปิดการใช้งานแล้ว", 409);

  const isDifferentGroup = String(record.groupId) !== String(target._id);
  const linkedUserId = record.linkedUserId ?? null;
  let balanceSatang = 0;
  let openPayments: MovePaymentBlocker[] = [];

  if (linkedUserId) {
    const user = await UserModel.findById(linkedUserId, { balanceSatang: 1, studentRecordId: 1 }).lean();
    if (!user || String(user.studentRecordId) !== String(record._id)) {
      throw new CohortServiceError("ข้อมูลการเชื่อมบัญชีกับระเบียนนักศึกษาไม่ถูกต้อง", 409);
    }
    balanceSatang = user.balanceSatang ?? 0;
    const payments = await PaymentModel.find(
      { userId: user._id, status: { $in: OPEN_PAYMENT_STATUSES }, collectionId: { $nin: await cancelledCollectionIds(user._id) } },
      { collectionId: 1, status: 1 }
    ).sort({ _id: 1 }).lean();
    if (payments.length > 0) {
      const collections = await CollectionModel.find(
        { _id: { $in: payments.map((payment) => payment.collectionId) } },
        { title: 1 }
      ).lean();
      const titleById = new Map(collections.map((collection) => [String(collection._id), collection.title]));
      openPayments = payments.map((payment) => ({
        paymentId: String(payment._id),
        collectionTitle: titleById.get(String(payment.collectionId)) ?? "รายการเก็บเงิน",
        status: payment.status as MovePaymentBlocker["status"],
      }));
    }
  }

  return {
    allowed: isDifferentGroup && balanceSatang === 0 && openPayments.length === 0,
    blockers: { balanceSatang, openPayments },
  };
}

export async function previewMoveStudent(studentRecordId: string, targetGroupId: string): Promise<MoveStudentPreview> {
  return getPreview(studentRecordId, targetGroupId);
}

export async function moveStudentToCohort(
  studentRecordId: string,
  targetGroupId: string,
  actor: ServiceActor
) {
  await dbConnect();
  if (!Types.ObjectId.isValid(studentRecordId)) throw new CohortServiceError("ไม่พบระเบียนนักศึกษา", 404);
  if (!Types.ObjectId.isValid(targetGroupId)) throw new CohortServiceError("ไม่พบรุ่นปลายทาง", 404);
  const record = await StudentRecordModel.findById(studentRecordId).lean();
  if (!record) throw new CohortServiceError("ไม่พบระเบียนนักศึกษา", 404);
  const target = await CohortGroupModel.findOne({ _id: new Types.ObjectId(targetGroupId), status: "active" }).lean();
  if (!target) throw new CohortServiceError("รุ่นปลายทางไม่มีอยู่หรือถูกปิดการใช้งานแล้ว", 409);
  if (String(record.groupId) === String(target._id)) {
    throw new CohortServiceError("นักศึกษาสังกัดรุ่นนี้อยู่แล้ว", 409);
  }

  const preview = await getPreview(studentRecordId, targetGroupId);
  if (!preview.allowed) {
    if (preview.blockers.balanceSatang !== 0) {
      throw new CohortServiceError("ย้ายรุ่นได้เมื่อยอดเครดิต/หนี้ของสมาชิกเป็น 0 บาทเท่านั้น", 409);
    }
    if (preview.blockers.openPayments.length > 0) {
      throw new CohortServiceError("ย้ายรุ่นไม่ได้ขณะมีรายการเก็บเงินที่ยังไม่ชำระหรือรอตรวจสอบ", 409);
    }
    throw new CohortServiceError("ไม่สามารถย้ายไปยังรุ่นเดิมได้", 409);
  }

  const oldGroupId = record.groupId;
  const newGroupId = target._id;
  const derivedCode = deriveCohortCode(record.studentId);
  const overrideGroupId = target.cohortCode === derivedCode ? null : newGroupId;
  const linkedUserId = record.linkedUserId ?? null;

  if (linkedUserId) {
    const userBefore = await UserModel.findOne(
      { _id: linkedUserId, studentRecordId: record._id, groupId: oldGroupId },
      { isGroupAdmin: 1 }
    ).lean();
    if (!userBefore) throw new CohortServiceError("ข้อมูลสมาชิกเปลี่ยนไประหว่างดำเนินการ กรุณาตรวจสอบใหม่", 409);
    const movedUser = await UserModel.findOneAndUpdate(
      {
        _id: linkedUserId,
        studentRecordId: record._id,
        groupId: oldGroupId,
        balanceSatang: 0,
      },
      { $set: { groupId: newGroupId, isGroupAdmin: false } },
      { returnDocument: "after" }
    ).lean();
    if (!movedUser) {
      throw new CohortServiceError("ยอดสมาชิกหรือรุ่นเปลี่ยนไประหว่างดำเนินการ กรุณาตรวจสอบใหม่", 409);
    }

    // Recheck after the user compare-and-set: a collection snapshot that began
    // just before the move may have tried to add a payment during the transition.
    const racedOpenPayment = await PaymentModel.exists({
      userId: movedUser._id,
      status: { $in: OPEN_PAYMENT_STATUSES },
      collectionId: { $nin: await cancelledCollectionIds(movedUser._id) },
    });
    if (racedOpenPayment) {
      await UserModel.updateOne(
        { _id: movedUser._id, groupId: newGroupId, studentRecordId: record._id },
        { $set: { groupId: oldGroupId, isGroupAdmin: Boolean(userBefore.isGroupAdmin) } }
      );
      throw new CohortServiceError("พบรายการเก็บเงินที่ยังเปิดอยู่ระหว่างย้ายรุ่น กรุณาลองใหม่", 409);
    }

    const movedRecord = await StudentRecordModel.findOneAndUpdate(
      {
        _id: record._id,
        groupId: oldGroupId,
        linkedUserId,
      },
      { $set: { groupId: newGroupId, cohortOverrideGroupId: overrideGroupId } },
      { returnDocument: "after" }
    ).lean();
    if (!movedRecord) {
      await UserModel.updateOne(
        { _id: linkedUserId, groupId: newGroupId, studentRecordId: record._id, balanceSatang: 0 },
        { $set: { groupId: oldGroupId, isGroupAdmin: Boolean(userBefore.isGroupAdmin) } }
      );
      throw new CohortServiceError("ระเบียนนักศึกษาเปลี่ยนไประหว่างดำเนินการ กรุณาลองใหม่", 409);
    }
    await writeMoveAudit(record, oldGroupId, newGroupId, linkedUserId, actor);
    return movedRecord;
  }

  const movedRecord = await StudentRecordModel.findOneAndUpdate(
    {
      _id: record._id,
      groupId: oldGroupId,
      linkedUserId: linkedUserId ?? null,
    },
    { $set: { groupId: newGroupId, cohortOverrideGroupId: overrideGroupId } },
    { returnDocument: "after" }
  ).lean();
  if (!movedRecord) throw new CohortServiceError("ระเบียนนักศึกษาเปลี่ยนระหว่างดำเนินการ กรุณาลองใหม่", 409);

  await writeMoveAudit(record, oldGroupId, newGroupId, linkedUserId, actor);
  return movedRecord;
}

async function writeMoveAudit(
  record: { _id: Types.ObjectId; studentId: string },
  oldGroupId: Types.ObjectId,
  newGroupId: Types.ObjectId,
  linkedUserId: Types.ObjectId | null,
  actor: ServiceActor
) {
  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: oldGroupId,
    category: "cohort",
    action: "student_moved",
    entityType: "student_record",
    entityId: record._id,
    metadata: {
      studentId: record.studentId,
      oldGroupId: String(oldGroupId),
      newGroupId: String(newGroupId),
      linkedUserId: linkedUserId ? String(linkedUserId) : null,
    },
  });
}
