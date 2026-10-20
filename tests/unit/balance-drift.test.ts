import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  AuditLogModel,
  MemberBalanceLedgerModel,
  UserModel,
} from "@/lib/db/models";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import {
  detectAndAuditBalanceDrift,
  findBalanceDrift,
  recomputeDetectedBalanceDrift,
} from "@/lib/balance/detect-balance-drift";
import {
  clearCollections,
  connectTestDb,
  disconnectTestDb,
  TEST_GROUP_ID,
} from "../setup/test-db";

describe("balance drift detection and deliberate repair", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() =>
    clearCollections("users", "memberbalanceledgers", "auditlogs")
  );

  async function seedBalances() {
    const studentRecordId = new mongoose.Types.ObjectId();
    const correct = await UserModel.create({
      googleId: "drift-correct-google",
      email: "drift-correct@ubu.ac.th",
      name: "ยอดตรง",
      groupId: TEST_GROUP_ID,
      status: "active",
      studentRecordId,
    });
    const drifted = await UserModel.create({
      googleId: "drift-wrong-google",
      email: "drift-wrong@ubu.ac.th",
      name: "ยอดไม่ตรง",
      groupId: TEST_GROUP_ID,
      status: "active",
      studentRecordId: new mongoose.Types.ObjectId(),
    });
    await writeLedgerEntry({
      userId: correct._id,
      studentRecordId,
      sourceType: "admin_adjustment",
      amountDeltaSatang: 5000,
    });
    await writeLedgerEntry({
      userId: drifted._id,
      studentRecordId: drifted.studentRecordId!,
      sourceType: "admin_adjustment",
      amountDeltaSatang: 7000,
    });
    await UserModel.findByIdAndUpdate(drifted._id, {
      $set: { balanceSatang: 9900 },
    });
    return { correct, drifted };
  }

  test("reports exact mismatches without changing balances or writing audits", async () => {
    const { drifted } = await seedBalances();

    const result = await findBalanceDrift();
    assert.equal(result.length, 1);
    assert.equal(String(result[0].userId), String(drifted._id));
    assert.deepEqual(
      {
        cachedSatang: result[0].cachedSatang,
        ledgerTotalSatang: result[0].ledgerTotalSatang,
        deltaSatang: result[0].deltaSatang,
      },
      { cachedSatang: 9900, ledgerTotalSatang: 7000, deltaSatang: 2900 }
    );
    assert.equal((await UserModel.findById(drifted._id).lean())!.balanceSatang, 9900);
    assert.equal(await AuditLogModel.countDocuments({}), 0);
  });

  test("cron-facing detection audits each mismatch without repairing it", async () => {
    const { drifted } = await seedBalances();

    assert.deepEqual(await detectAndAuditBalanceDrift(), { mismatches: 1 });
    assert.equal((await UserModel.findById(drifted._id).lean())!.balanceSatang, 9900);
    const audit = await AuditLogModel.findOne({
      action: "balance_drift_detected",
      entityId: drifted._id,
    }).lean();
    assert.equal(audit?.metadata.cachedSatang, 9900);
    assert.equal(audit?.metadata.ledgerTotalSatang, 7000);
  });

  test("the deliberate repair fixes only drift and audits the actual change", async () => {
    const { correct, drifted } = await seedBalances();

    assert.deepEqual(await recomputeDetectedBalanceDrift(), {
      detected: 1,
      repaired: 1,
    });
    assert.equal((await UserModel.findById(drifted._id).lean())!.balanceSatang, 7000);
    assert.equal((await UserModel.findById(correct._id).lean())!.balanceSatang, 5000);
    assert.equal(
      await MemberBalanceLedgerModel.countDocuments({}),
      2,
      "repair must not invent ledger rows"
    );
    const audit = await AuditLogModel.findOne({
      action: "balance_recomputed",
      entityId: drifted._id,
    }).lean();
    assert.equal(audit?.metadata.fromSatang, 9900);
    assert.equal(audit?.metadata.toSatang, 7000);
  });
});
