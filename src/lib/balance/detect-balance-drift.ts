import type { Types } from "mongoose";
import mongoose from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { MemberBalanceLedgerModel, UserModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { recomputeUserBalance } from "@/lib/balance/ledger";
import { notifySecurityAdmins } from "@/lib/security/admin-alert";

export type BalanceDrift = {
  userId: Types.ObjectId;
  groupId: Types.ObjectId | null;
  email: string;
  cachedSatang: number;
  ledgerTotalSatang: number;
  deltaSatang: number;
};

/** Read-only comparison of active users' cached balances against their ledger totals. */
export async function findBalanceDrift(groupId?: string): Promise<BalanceDrift[]> {
  await dbConnect();

  const [ledgerTotals, users] = await Promise.all([
    MemberBalanceLedgerModel.aggregate<{
      _id: { userId: Types.ObjectId; groupId: Types.ObjectId };
      total: number;
    }>([
      ...(groupId ? [{ $match: { groupId: new mongoose.Types.ObjectId(groupId) } }] : []),
      {
        $group: {
          _id: { userId: "$userId", groupId: "$groupId" },
          total: { $sum: "$amountDeltaSatang" },
        },
      },
    ]),
    UserModel.find(
      { status: "active", ...(groupId ? { groupId } : {}) },
      { balanceSatang: 1, email: 1, groupId: 1 }
    ).lean(),
  ]);
  const totalsByUser = new Map(
    ledgerTotals.map((entry) => [`${String(entry._id.userId)}:${String(entry._id.groupId)}`, entry.total])
  );

  return users.flatMap((user) => {
    const ledgerTotalSatang = totalsByUser.get(`${String(user._id)}:${String(user.groupId)}`) ?? 0;
    if (user.balanceSatang === ledgerTotalSatang) return [];
    return [
      {
        userId: user._id,
        groupId: user.groupId ?? null,
        email: user.email,
        cachedSatang: user.balanceSatang,
        ledgerTotalSatang,
        deltaSatang: user.balanceSatang - ledgerTotalSatang,
      },
    ];
  });
}

/** Cron-facing detector: records mismatches but deliberately never repairs money automatically. */
export async function detectAndAuditBalanceDrift(): Promise<{
  mismatches: number;
}> {
  const drifted = await findBalanceDrift();
  for (const drift of drifted) {
    await writeAuditLog({
      actorUserId: null,
      actorEmail: "system",
      groupId: drift.groupId,
      category: "balance",
      action: "balance_drift_detected",
      entityType: "User",
      entityId: drift.userId,
      metadata: {
        cachedSatang: drift.cachedSatang,
        ledgerTotalSatang: drift.ledgerTotalSatang,
        deltaSatang: drift.deltaSatang,
      },
    });
  }
  if (drifted.length > 0) {
    try {
      await notifySecurityAdmins({
        alertKey: "balance-drift",
        subject: `ตรวจพบความคลาดเคลื่อนยอดเครดิต (${drifted.length} บัญชี)`,
        summary: `ระบบตรวจพบ cached balance ไม่ตรงกับ MemberBalanceLedger จำนวน ${drifted.length} บัญชี และได้บันทึกไว้ใน AuditLog แล้ว`,
        details: drifted
          .slice(0, 10)
          .map((d) => `${d.email}: cached=${d.cachedSatang} satang, ledger=${d.ledgerTotalSatang} satang`)
          .join("\n"),
      });
    } catch {
      // Alerting must never prevent cron diagnostics from returning.
    }
  }
  return { mismatches: drifted.length };
}

/** Deliberate operator repair used by the maintenance script, never by cron. */
export async function recomputeDetectedBalanceDrift(): Promise<{
  detected: number;
  repaired: number;
}> {
  const drifted = await findBalanceDrift();
  let repaired = 0;
  for (const drift of drifted) {
    const toSatang = await recomputeUserBalance(drift.userId);
    if (drift.cachedSatang === toSatang) continue;
    await writeAuditLog({
      actorUserId: null,
      actorEmail: "system",
      groupId: drift.groupId,
      category: "balance",
      action: "balance_recomputed",
      entityType: "User",
      entityId: drift.userId,
      metadata: {
        fromSatang: drift.cachedSatang,
        toSatang,
      },
    });
    repaired++;
  }
  return { detected: drifted.length, repaired };
}
