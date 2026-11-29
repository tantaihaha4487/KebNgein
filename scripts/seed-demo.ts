/**
 * Demo data for a local dev database: four cohorts (66–69), each with members, a recurring
 * cycle, collections in every state, slips, balances, central-fund entries and notifications.
 *
 * Runs through the app's own services (collection creation, approval, ledger) wherever one
 * exists so the seeded rows obey the same invariants as real ones, then backdates
 * timestamps so the monthly charts have several months to draw.
 *
 * Refuses to run twice (demo users are tagged by a `demo-seed:` googleId), in production,
 * or against a database with real-looking members. Demo emails use the reserved `.test`
 * TLD so a queued notice can never reach a real mailbox.
 */
import { createHash } from "node:crypto";
import mongoose, { Types } from "mongoose";
import sharp from "sharp";
import { dbConnect } from "@/lib/db/connect";
import {
  AppSettingsModel,
  APP_SETTINGS_ID,
  AuditLogModel,
  BillingCycleModel,
  CohortGroupModel,
  CollectionModel,
  MemberBalanceLedgerModel,
  NotificationJobModel,
  NotificationLogModel,
  PaymentModel,
  SlipSubmissionModel,
  StudentRecordModel,
  TreasuryEntryModel,
  UserModel,
} from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { createCohort } from "@/lib/cohorts/manage";
import { createCollectionWithPayments } from "@/lib/billing/create-collection";
import { approvePayment } from "@/lib/billing/approve-payment";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { buildCycleRunKey, renderCycleTitle } from "@/lib/billing/run-due-cycles";
import { createBatch } from "@/lib/batches/create-batch";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import { createTreasuryEntry } from "@/lib/treasury/entries";
import { enqueuePaymentRejectedNotice } from "@/lib/notifications/enqueue";
import { uploadSlipFile } from "@/lib/storage/gridfs";
import { writeAuditLog } from "@/lib/audit/log";
import { PDPA_CONSENT_VERSION } from "@/lib/constants";

const DEMO_GOOGLE_ID_PREFIX = "demo-seed:";
const DEMO_EMAIL_DOMAIN = "demo.kebngein.test";
// 13 zeros passes the PromptPay format check, so QR codes render, but no bank resolves it —
// nobody testing the pay flow can send real money to a stranger by accident.
const DEMO_PROMPTPAY_ID = "0000000000000";
const COHORTS = [
  { code: "66", members: 14 },
  { code: "67", members: 16 },
  { code: "68", members: 18 },
  { code: "69", members: 20 },
] as const;

const FIRST_NAMES = [
  "กิตติพงษ์", "ณัฐธิดา", "ธนากร", "พิมพ์ชนก", "ศุภชัย", "อารียา", "วรเมธ", "ชลธิชา", "ปัณณวัฒน์", "สุพิชญา",
  "ภูริณัฐ", "กัญญาณัฐ", "ธีรภัทร", "มนัสนันท์", "อนุชา", "ปวีณา", "รัฐศาสตร์", "นันทิชา", "จิรายุ", "เบญจวรรณ",
  "ธนวัฒน์", "ศิริลักษณ์", "พงศกร", "วรัญญา", "ณัฐวุฒิ", "อภิชญา", "สิทธิชัย", "กมลชนก", "ภานุวัฒน์", "ชนิกานต์",
];
const LAST_NAMES = [
  "ศรีสุข", "บุญมา", "ทองดี", "แก้วมณี", "วงศ์ใหญ่", "สายทอง", "พรหมมา", "จันทร์หอม", "อินทร์แก้ว", "สมบูรณ์",
  "ใจดี", "รักษาศิลป์", "นาคประเสริฐ", "ศรีวิไล", "คำภา", "มั่นคง", "ชัยวงศ์", "พิทักษ์ธรรม", "สุวรรณรัตน์", "บุญเรือง",
];
const NICKNAMES = [
  "บอส", "มายด์", "เจมส์", "พลอย", "เต้", "ฟ้า", "ภูมิ", "ออม", "ปั้น", "เฟิร์น",
  "ต้น", "แพรว", "กาย", "มิ้นท์", "เอิร์ธ", "น้ำ", "ไบร์ท", "แป้ง", "นนท์", "อิ๋ม",
];

/** Deterministic, so two developers seeding get the same picture. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261111);
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

/** A wall-clock moment in Asia/Bangkok (UTC+7, no DST). */
const bkk = (iso: string) => new Date(`${iso}+07:00`);
const addHours = (date: Date, hours: number) => new Date(date.getTime() + hours * 3_600_000);
const baht = (amount: number) => amount * 100;

type Actor = { id: string; email: string };
type Member = { userId: Types.ObjectId; studentRecordId: Types.ObjectId; studentId: string; name: string; email: string };
type Outcome = "paid" | "over" | "under" | "pending" | "pending_mismatch" | "rejected" | "unpaid";

/** When each seeded document "really" happened; applied in one pass at the end. */
const backdate = {
  collections: new Map<string, Date>(),
  paymentReviewed: new Map<string, Date>(),
  slips: new Map<string, Date>(),
  adjustments: new Map<string, Date>(),
};

let slipCounter = 0;
async function makeSlipImage(lines: string[]): Promise<Buffer> {
  slipCounter++;
  const text = lines
    .map((line, i) => `<text x="40" y="${150 + i * 54}" font-size="30" fill="#1f2937">${line}</text>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" font-family="sans-serif">
    <rect width="600" height="800" fill="#f8fafc"/><rect width="600" height="90" fill="#1e3a8a"/>
    <text x="40" y="58" font-size="34" fill="#fff">DEMO SLIP · สลิปตัวอย่าง</text>${text}
    <text x="40" y="760" font-size="20" fill="#94a3b8">not a real transfer #${slipCounter}</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Mirrors POST /api/member/payments/[id]/slip without the HTTP and lock layers. */
async function submitSlip(paymentId: Types.ObjectId, member: Member, paidSatang: number, at: Date, note: string | null) {
  const payment = await PaymentModel.findById(paymentId);
  if (!payment) throw new Error("payment vanished");
  const reference = `DEMO${String(slipCounter + 1).padStart(8, "0")}`;
  const buffer = await makeSlipImage([
    "โอนเงินสำเร็จ",
    `จำนวน ${(paidSatang / 100).toFixed(2)} บาท`,
    `จาก ${member.name}`,
    `เลขที่อ้างอิง ${reference}`,
  ]);
  const gridfsFileId = await uploadSlipFile(buffer, `demo-slip-${reference}.png`, "image/png");
  const slip = await SlipSubmissionModel.create({
    groupId: payment.groupId,
    paymentId: payment._id,
    userId: member.userId,
    gridfsFileId,
    fileHash: createHash("sha256").update(buffer).digest("hex"),
    mimeType: "image/png",
    fileSize: buffer.byteLength,
    submittedPaidAmountSatang: paidSatang,
    memberNote: note,
    ocrRawText: `โอนเงินสำเร็จ ${(paidSatang / 100).toFixed(2)} บาท ${reference}`,
    ocrExtractedAmountSatang: paidSatang,
    ocrExtractedDateTime: at,
    ocrExtractedReferenceId: reference,
    ocrExtractedReceiverText: "บัญชีตัวอย่าง (DEMO)",
  });
  const previous = payment.activeSlipSubmissionId;
  await PaymentModel.updateOne(
    { _id: payment._id },
    {
      $inc: { mutationRevision: 1 },
      $set: {
        activeSlipSubmissionId: slip._id,
        status: "pending_review",
        rejectionReason: null,
        reviewedBy: null,
        reviewedAt: null,
        adminReviewNote: null,
      },
    }
  );
  if (previous) {
    await SlipSubmissionModel.updateOne({ _id: previous }, { $set: { supersededAt: at, supersededBy: slip._id } });
  }
  await writeAuditLog({
    actorUserId: String(member.userId),
    actorEmail: member.email,
    groupId: payment.groupId,
    category: "payment",
    action: "slip_submitted",
    entityType: "Payment",
    entityId: payment._id,
    metadata: { slipSubmissionId: String(slip._id), submittedPaidAmountSatang: paidSatang },
  });
  backdate.slips.set(String(slip._id), at);
  return slip._id;
}

/** Mirrors the reject route: status change, completion sync, audit, member notice. */
async function rejectPayment(paymentId: Types.ObjectId, slipId: Types.ObjectId, admin: Actor, reason: string, member: Member, title: string) {
  const rejected = await PaymentModel.findOneAndUpdate(
    { _id: paymentId, status: "pending_review", activeSlipSubmissionId: slipId },
    {
      $inc: { mutationRevision: 1 },
      $set: { status: "rejected", reviewedBy: new Types.ObjectId(admin.id), reviewedAt: new Date(), rejectionReason: reason },
    },
    { returnDocument: "after" }
  );
  if (!rejected) throw new Error("reject lost a race it cannot have");
  await syncCollectionCompletion(rejected.collectionId, { userId: admin.id, email: admin.email });
  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email,
    groupId: rejected.groupId,
    category: "payment",
    action: "rejected",
    entityType: "Payment",
    entityId: rejected._id,
    metadata: { rejectionReason: reason },
  });
  await enqueuePaymentRejectedNotice({
    groupId: rejected.groupId,
    paymentId: rejected._id,
    collectionId: rejected.collectionId,
    recipientUserId: rejected.userId,
    recipientEmail: member.email,
    templateData: {
      memberName: member.name,
      collectionTitle: title,
      rejectionReason: reason,
      paymentUrl: `${process.env.APP_URL ?? ""}/payments/${rejected._id}`,
    },
  });
}

/**
 * Plays out one collection: every still-open payment gets the outcome `decide` picks for
 * its member. Payments the creation step already covered from credit are left alone.
 */
async function settleCollection(opts: {
  collectionId: string;
  title: string;
  members: Member[];
  admin: Actor;
  createdAt: Date;
  dueDate: Date;
  now: Date;
  decide: (memberIndex: number) => Outcome;
}) {
  backdate.collections.set(opts.collectionId, opts.createdAt);
  const payments = await PaymentModel.find({ collectionId: opts.collectionId }).lean();
  const indexByUser = new Map(opts.members.map((m, i) => [String(m.userId), i]));
  // Past collections were paid somewhere inside their window; a still-open one, up to now.
  const windowEnd = Math.min(opts.dueDate.getTime(), opts.now.getTime() - 3_600_000);
  const windowHours = Math.max(2, Math.floor((windowEnd - opts.createdAt.getTime()) / 3_600_000));

  for (const payment of payments) {
    if (payment.status !== "unpaid") continue;
    const index = indexByUser.get(String(payment.userId));
    if (index === undefined) continue;
    const member = opts.members[index];
    const outcome = opts.decide(index);
    if (outcome === "unpaid") continue;

    const net = payment.netAmountDueSatang;
    const paid =
      outcome === "over" ? net + baht(50)
      : outcome === "under" ? net - baht(20)
      : outcome === "pending_mismatch" ? net - baht(50)
      : net;
    const isPending = outcome === "pending" || outcome === "pending_mismatch";
    const submittedAt = isPending
      ? addHours(new Date(windowEnd), -randInt(1, Math.min(40, windowHours - 1)))
      : addHours(opts.createdAt, randInt(1, windowHours - 1));
    const note =
      outcome === "pending_mismatch" ? "โอนไปก่อนบางส่วน เดี๋ยวโอนเพิ่มให้ครับ"
      : outcome === "over" ? "โอนเกินมา ฝากเก็บเป็นเครดิตไว้ได้เลย"
      : index % 6 === 0 ? "โอนแล้วค่ะ รบกวนตรวจสอบด้วยนะคะ"
      : null;
    const slipId = await submitSlip(payment._id, member, paid, submittedAt, note);
    if (isPending) continue;

    const reviewedAt = new Date(Math.min(addHours(submittedAt, randInt(1, 20)).getTime(), opts.now.getTime() - 600_000));
    if (outcome === "rejected") {
      await rejectPayment(payment._id, slipId, opts.admin, "ยอดในสลิปไม่ตรงกับยอดที่ต้องจ่าย กรุณาส่งสลิปใหม่", member, opts.title);
    } else {
      const result = await approvePayment({
        paymentId: payment._id,
        groupId: payment.groupId,
        expectedSlipSubmissionId: slipId,
        paidAmountSatang: paid,
        note: outcome === "under" ? "จ่ายขาด 20 บาท ยกยอดไปรอบถัดไป" : null,
        admin: opts.admin,
      });
      if (!result.ok) throw new Error(`approve failed: ${result.error}`);
    }
    backdate.paymentReviewed.set(String(payment._id), reviewedAt);
  }
}

async function seedCohortPeople(group: { _id: Types.ObjectId; cohortCode: string }, count: number, offset: number) {
  const joined = bkk("2026-07-20T09:00:00");
  const members: Member[] = [];
  const studentId = (seq: number) => `${group.cohortCode}114040${String(seq).padStart(3, "0")}`;
  const person = (i: number) => {
    const first = FIRST_NAMES[(offset + i) % FIRST_NAMES.length];
    const last = LAST_NAMES[(offset * 3 + i * 7) % LAST_NAMES.length];
    return { fullName: `${first} ${last}`, nickname: NICKNAMES[(offset + i * 3) % NICKNAMES.length] };
  };

  for (let i = 0; i < count; i++) {
    const id = studentId(i + 1);
    const { fullName, nickname } = person(i);
    const email = `demo.${id}@${DEMO_EMAIL_DOMAIN}`;
    const record = await StudentRecordModel.create({ studentId: id, fullName, nickname, rosterEmail: email, groupId: group._id, status: "linked" });
    const user = await UserModel.create({
      googleId: `${DEMO_GOOGLE_ID_PREFIX}${id}`,
      email,
      emailVerified: true,
      name: fullName,
      // The first member of each cohort is its Group admin (an active, linked member).
      isGroupAdmin: i === 0,
      groupId: group._id,
      status: "active",
      studentRecordId: record._id,
      submittedStudentId: id,
      submittedCohortCode: group.cohortCode,
      pdpaConsentAt: addHours(joined, i),
      pdpaConsentVersion: PDPA_CONSENT_VERSION,
      lastLoginAt: addHours(bkk("2026-11-10T08:00:00"), -randInt(0, 200)),
    });
    await StudentRecordModel.updateOne({ _id: record._id }, { $set: { linkedUserId: user._id } });
    await UserModel.collection.updateOne({ _id: user._id }, { $set: { createdAt: addHours(joined, i) } });
    members.push({ userId: user._id, studentRecordId: record._id, studentId: id, name: fullName, email });
  }

  // Roster rows nobody has claimed yet, plus one the admin switched off.
  for (let i = 0; i < 3; i++) {
    const { fullName, nickname } = person(count + i);
    await StudentRecordModel.create({ studentId: studentId(count + i + 1), fullName, nickname, groupId: group._id, status: "available" });
  }
  const disabled = person(count + 3);
  await StudentRecordModel.create({ studentId: studentId(count + 4), ...disabled, groupId: group._id, status: "disabled" });

  // People waiting in (or bounced from) the approval queue: their ID is not on the roster.
  const waiting = [
    { seq: 901, status: "pending" as const, rejectionReason: null },
    { seq: 902, status: "pending" as const, rejectionReason: null },
    { seq: 903, status: "rejected" as const, rejectionReason: "ไม่พบรหัสนักศึกษานี้ในรายชื่อรุ่น กรุณาตรวจสอบแล้วส่งใหม่" },
  ];
  for (const [i, entry] of waiting.entries()) {
    const id = studentId(entry.seq);
    const { fullName } = person(count + 5 + i);
    await UserModel.create({
      googleId: `${DEMO_GOOGLE_ID_PREFIX}${id}`,
      email: `demo.${id}@${DEMO_EMAIL_DOMAIN}`,
      emailVerified: true,
      name: fullName,
      status: entry.status,
      submittedStudentId: id,
      submittedCohortCode: group.cohortCode,
      rejectionReason: entry.rejectionReason,
      pdpaConsentAt: bkk("2026-11-09T10:00:00"),
      pdpaConsentVersion: PDPA_CONSENT_VERSION,
      lastLoginAt: bkk("2026-11-09T10:00:00"),
    });
  }
  return members;
}

async function seedCohortMoney(group: { _id: Types.ObjectId; cohortCode: string }, members: Member[], now: Date) {
  const admin: Actor = { id: String(members[0].userId), email: members[0].email };
  const n = members.length;
  const last = n - 1;

  // --- Recurring room fee: four monthly windows, the newest still open -----------------
  const cycleStart = bkk("2026-08-03T08:00:00");
  const windows = [cycleStart, bkk("2026-09-02T08:00:00"), bkk("2026-10-02T08:00:00"), bkk("2026-11-01T08:00:00")];
  const cycle = await BillingCycleModel.create({
    groupId: group._id,
    name: "ค่าห้องรายเดือน",
    collectionTitleTemplate: "ค่าห้องประจำงวด {date}",
    amountSatang: baht(100),
    intervalDays: 30,
    startDate: cycleStart,
    dueInDays: 14,
    description: "เก็บเข้ากองกลางรุ่นทุก 30 วัน ใช้จ่ายค่ากิจกรรมและของใช้ส่วนรวม",
    active: true,
    lastRunAt: windows[3],
    nextRunAt: bkk("2026-12-01T08:00:00"),
    createdBy: admin.id,
  });
  await BillingCycleModel.create({
    groupId: group._id,
    name: "ค่าเครื่องถ่ายเอกสาร (หยุดใช้)",
    collectionTitleTemplate: "ค่าถ่ายเอกสาร {date}",
    amountSatang: baht(30),
    intervalDays: 60,
    startDate: cycleStart,
    dueInDays: 7,
    description: "หยุดเก็บตั้งแต่ภาคเรียนนี้",
    active: false,
    nextRunAt: bkk("2027-01-05T08:00:00"),
    createdBy: admin.id,
  });

  const recurring = async (windowStart: Date, decide: (i: number) => Outcome) => {
    const title = renderCycleTitle(cycle.collectionTitleTemplate, windowStart);
    const dueDate = addHours(windowStart, 14 * 24);
    const created = await createCollectionWithPayments({
      groupId: group._id,
      type: "recurring",
      title,
      reason: "ค่าห้องประจำงวด เข้ากองกลางรุ่น",
      amountPerMemberSatang: baht(100),
      dueDate,
      createdBy: admin.id,
      billingCycleId: cycle._id,
      cycleRunKey: buildCycleRunKey(cycle._id, windowStart),
    });
    await settleCollection({ collectionId: created.collectionId, title, members, admin, createdAt: windowStart, dueDate, now, decide });
  };

  // Aug: everyone pays; one overpays (credit +50), one underpays (debt -20).
  await recurring(windows[0], (i) => (i === 3 ? "over" : i === 5 ? "under" : "paid"));
  // Sep: that credit and debt carry into this round; another member overpays, leaving a
  // credit that is still unspent at the end.
  await recurring(windows[1], (i) => (i === 7 ? "over" : "paid"));
  // Oct: almost everyone; one straggler never pays (shows as overdue).
  await recurring(windows[2], (i) => (i === last ? "unpaid" : "paid"));

  // --- One-off: cohort shirt, past due with a few still open -----------------------------
  const shirtCreated = bkk("2026-10-06T10:30:00");
  const shirtDue = bkk("2026-10-24T23:59:00");
  const shirt = await createCollectionWithPayments({
    groupId: group._id,
    type: "urgent",
    title: "ค่าเสื้อรุ่น",
    reason: "สั่งตัดเสื้อรุ่น ต้องมัดจำร้านภายในสิ้นเดือน",
    amountPerMemberSatang: baht(250),
    dueDate: shirtDue,
    createdBy: admin.id,
  });
  await settleCollection({
    collectionId: shirt.collectionId, title: "ค่าเสื้อรุ่น", members, admin, createdAt: shirtCreated, dueDate: shirtDue, now,
    decide: (i) => (i === last || i === last - 1 ? "unpaid" : i === last - 2 ? "rejected" : "paid"),
  });

  // An admin refund big enough to cover the next room fee outright → `paid_by_credit`.
  const adjustedAt = bkk("2026-10-28T14:00:00");
  await writeLedgerEntry({
    userId: members[2].userId,
    studentRecordId: members[2].studentRecordId,
    sourceType: "admin_adjustment",
    amountDeltaSatang: baht(100),
    reason: "คืนเงินค่าอุปกรณ์ที่สำรองจ่ายให้รุ่น",
    actorUserId: admin.id,
  });
  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email,
    groupId: group._id,
    category: "balance",
    action: "admin_adjustment",
    entityType: "User",
    entityId: members[2].userId,
    metadata: { amountDeltaSatang: baht(100), reason: "คืนเงินค่าอุปกรณ์ที่สำรองจ่ายให้รุ่น", targetEmail: members[2].email },
  });
  backdate.adjustments.set(String(members[2].userId), adjustedAt);

  // Nov (open, due in a few days): a realistic mid-collection mix.
  await recurring(windows[3], (i) => {
    if (i === 8 || i === 9) return "pending";
    if (i === 10) return "pending_mismatch";
    if (i === 11) return "rejected";
    return i % 5 < 2 || i === 0 ? "paid" : "unpaid";
  });

  // --- Central fund ------------------------------------------------------------------------
  const scale = n / 14;
  const amount = (value: number) => baht(Math.round((value * scale) / 10) * 10);
  await CohortGroupModel.updateOne(
    { _id: group._id },
    {
      $set: {
        "settings.treasuryOpeningBalanceSatang": amount(1500),
        "settings.promptPayEnabled": true,
        "settings.promptPayId": DEMO_PROMPTPAY_ID,
        "settings.promptPayRecipientName": "บัญชีตัวอย่าง (DEMO)",
      },
    }
  );
  const entries: Array<[type: "income" | "expense", title: string, value: number, on: string, note: string | null]> = [
    ["expense", "ค่าป้ายไวนิลรับน้อง", 850, "2026-08-20", "ร้านป้ายหน้ามหาวิทยาลัย"],
    ["income", "เงินสนับสนุนจากภาควิชา", 2000, "2026-09-10", "สนับสนุนกิจกรรมรุ่นประจำปี"],
    ["expense", "ค่าน้ำดื่มและขนมประชุมรุ่น", 320, "2026-09-15", null],
    ["expense", "มัดจำค่าเสื้อรุ่น", 1500, "2026-10-08", "มัดจำ 50% ที่เหลือจ่ายตอนรับของ"],
    ["income", "ขายเสื้อรุ่นเพิ่มเติม", 600, "2026-10-30", "ขายให้รุ่นพี่ 3 ตัว"],
    ["expense", "ค่าอุปกรณ์กีฬาสี", 780, "2026-11-06", "ลูกฟุตบอล เชือก และนกหวีด"],
  ];
  for (const [entryType, title, value, on, note] of entries) {
    const entry = await createTreasuryEntry({
      groupId: group._id, entryType, title, amountSatang: amount(value), occurredOn: bkk(`${on}T12:00:00`), note, createdBy: admin.id,
    });
    await TreasuryEntryModel.collection.updateOne({ _id: entry._id }, { $set: { createdAt: bkk(`${on}T12:00:00`) } });
  }
  // One entry recorded by mistake and voided, so the voided state is on screen too.
  const mistaken = await createTreasuryEntry({
    groupId: group._id, entryType: "expense", title: "ค่าพิมพ์โปสเตอร์ (บันทึกซ้ำ)", amountSatang: amount(320),
    occurredOn: bkk("2026-09-16T12:00:00"), note: null, createdBy: admin.id,
  });
  await TreasuryEntryModel.updateOne(
    { _id: mistaken._id },
    { $set: { status: "voided", voidedBy: admin.id, voidedAt: bkk("2026-09-17T09:00:00"), voidReason: "บันทึกซ้ำกับรายการค่าน้ำดื่มและขนม" } }
  );
}

/** The Super admin's sports-day collection across all four cohorts, mid-flight. */
async function seedBatch(superAdmin: Actor, cohorts: Array<{ group: { _id: Types.ObjectId }; members: Member[] }>, now: Date) {
  const title = "ค่ากิจกรรมกีฬาสีคณะ";
  const dueDate = bkk("2026-11-25T23:59:00");
  const createdAt = bkk("2026-11-05T09:00:00");
  const batch = await createBatch(
    { title, reason: "ค่าเสื้อกีฬาสีและค่าอาหารวันงาน เก็บพร้อมกันทุกรุ่น", amountPerMemberSatang: baht(150), dueDate, groupIds: cohorts.map((c) => String(c.group._id)) },
    superAdmin
  );
  const batchId = batch.batchId;
  await mongoose.connection.collection("collectionbatches").updateOne({ _id: new Types.ObjectId(batchId) }, { $set: { createdAt } });
  for (const { group, members } of cohorts) {
    const collection = await CollectionModel.findOne({ batchId, groupId: group._id }, { _id: 1 }).lean();
    if (!collection) throw new Error("batch did not reach a cohort");
    await settleCollection({
      collectionId: String(collection._id), title, members, admin: superAdmin, createdAt, dueDate, now,
      // The over- and underpayment here are never consumed by a later collection, so each
      // cohort ends with one member in credit and one in debt.
      decide: (i) => (i === 4 || i === 6 ? "pending" : i === 3 ? "over" : i === 9 ? "under" : i % 3 === 0 ? "paid" : "unpaid"),
    });
  }
}

/** The dev queue never sends, so play the outcomes: old notices delivered, a few recent ones not. */
async function settleNotifications(groupIds: Types.ObjectId[], now: Date) {
  const recent = addHours(now, -12 * 24);
  const jobs = await NotificationJobModel.find({ groupId: { $in: groupIds } }).sort({ _id: 1 }).lean();
  let i = 0;
  for (const job of jobs) {
    i++;
    const collectionDate = job.collectionId ? backdate.collections.get(String(job.collectionId)) : undefined;
    const reviewed = job.paymentId ? backdate.paymentReviewed.get(String(job.paymentId)) : undefined;
    const at = job.type === "collection_notice" ? collectionDate ?? now : reviewed ?? collectionDate ?? now;
    const isRecent = at > recent;
    const outcome = isRecent && i % 11 === 3 ? "failed" : isRecent && i % 11 === 7 ? "queued" : "sent";
    const set: Record<string, unknown> = { createdAt: at, scheduledFor: at, updatedAt: addHours(at, 0.1) };
    if (outcome === "sent") {
      Object.assign(set, { status: "sent", attempts: 1, providerMessageId: `demo-${job._id}` });
      const log = await NotificationLogModel.create({ notificationJobId: job._id, attemptNumber: 1, status: "sent", providerMessageId: `demo-${job._id}` });
      await NotificationLogModel.collection.updateOne({ _id: log._id }, { $set: { createdAt: addHours(at, 0.1) } });
    } else if (outcome === "failed") {
      const error = "Demo: mailbox unavailable (550)";
      Object.assign(set, { status: "failed", attempts: job.maxAttempts, lastError: error });
      for (let attempt = 1; attempt <= job.maxAttempts; attempt++) {
        const log = await NotificationLogModel.create({ notificationJobId: job._id, attemptNumber: attempt, status: "failed", errorMessage: error });
        await NotificationLogModel.collection.updateOne({ _id: log._id }, { $set: { createdAt: addHours(at, attempt * 0.2) } });
      }
    }
    await NotificationJobModel.collection.updateOne({ _id: job._id }, { $set: set });
  }
  const totals = await NotificationJobModel.aggregate<{ _id: { c: Types.ObjectId; s: string }; n: number }>([
    { $match: { groupId: { $in: groupIds }, collectionId: { $ne: null }, type: "collection_notice" } },
    { $group: { _id: { c: "$collectionId", s: "$status" }, n: { $sum: 1 } } },
  ]);
  for (const row of totals) {
    if (row._id.s !== "sent" && row._id.s !== "failed") continue;
    await CollectionModel.updateOne({ _id: row._id.c }, { $set: { [`notificationSummary.${row._id.s}`]: row.n } });
  }
}

/** Services stamp everything "now"; move each row to the moment the story says it happened. */
async function applyBackdates(groupIds: Types.ObjectId[]) {
  for (const [id, at] of backdate.collections) {
    await CollectionModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { createdAt: at, updatedAt: at } });
    await PaymentModel.collection.updateMany({ collectionId: new Types.ObjectId(id) }, { $set: { createdAt: at, updatedAt: at } });
    // Credit spent / debt carried at creation belongs to the creation moment.
    await MemberBalanceLedgerModel.collection.updateMany(
      { collectionId: new Types.ObjectId(id), sourceType: "credit_applied" },
      { $set: { createdAt: at } }
    );
    await AuditLogModel.collection.updateMany({ entityId: new Types.ObjectId(id) }, { $set: { createdAt: at } });
  }
  for (const [id, at] of backdate.slips) {
    const slip = await SlipSubmissionModel.findById(id, { paymentId: 1 }).lean();
    await SlipSubmissionModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { createdAt: at } });
    if (!slip) continue;
    await PaymentModel.collection.updateOne({ _id: slip.paymentId }, { $set: { updatedAt: at } });
    await AuditLogModel.collection.updateMany({ entityId: slip.paymentId, action: "slip_submitted" }, { $set: { createdAt: at } });
  }
  for (const [id, at] of backdate.paymentReviewed) {
    const _id = new Types.ObjectId(id);
    await PaymentModel.collection.updateOne({ _id }, { $set: { reviewedAt: at, updatedAt: at } });
    await MemberBalanceLedgerModel.collection.updateMany(
      { paymentId: _id, sourceType: { $in: ["overpayment", "underpayment"] } },
      { $set: { createdAt: at } }
    );
    await AuditLogModel.collection.updateMany({ entityId: _id, action: { $ne: "slip_submitted" } }, { $set: { createdAt: at } });
  }
  for (const [userId, at] of backdate.adjustments) {
    const _id = new Types.ObjectId(userId);
    await MemberBalanceLedgerModel.collection.updateMany({ userId: _id, sourceType: "admin_adjustment" }, { $set: { createdAt: at } });
    await AuditLogModel.collection.updateMany({ entityId: _id, action: "admin_adjustment" }, { $set: { createdAt: at } });
  }
  // Collections that completed did so when their last payment was approved.
  const completed = await CollectionModel.find({ groupId: { $in: groupIds }, status: "completed" }, { _id: 1 }).lean();
  for (const collection of completed) {
    const latest = await PaymentModel.findOne({ collectionId: collection._id }).sort({ updatedAt: -1 }).lean();
    if (latest?.updatedAt) await CollectionModel.collection.updateOne({ _id: collection._id }, { $set: { updatedAt: latest.updatedAt } });
  }
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed demo data in production.");
  await dbConnect();
  const dbName = mongoose.connection.db?.databaseName;

  if (await UserModel.exists({ googleId: { $regex: `^${DEMO_GOOGLE_ID_PREFIX}` } })) {
    throw new Error(`Demo data already exists in "${dbName}". Nothing was changed.`);
  }
  // Real members mean real money records; demo rows must never be mixed into them.
  const realMembers = await UserModel.countDocuments({ studentRecordId: { $ne: null } });
  const existingRecords = await StudentRecordModel.countDocuments();
  if (realMembers > 0 || existingRecords > 0) {
    throw new Error(`"${dbName}" already has ${existingRecords} student record(s). Demo seeding only runs on an empty roster.`);
  }

  const superUser = await UserModel.findOne({ isSuperAdmin: true }).sort({ createdAt: 1 }).lean();
  if (!superUser) throw new Error("No Super admin yet — sign in once with an ADMIN_EMAILS account, then run this again.");
  const superAdmin: Actor = { id: String(superUser._id), email: superUser.email };
  const now = new Date();

  await getSettings();
  // Old settings documents predate this field; without it cohort year labels have no anchor.
  await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID, currentAcademicYear: { $exists: false } }, { $set: { currentAcademicYear: 2569 } });

  const seeded: Array<{ group: { _id: Types.ObjectId; cohortCode: string }; members: Member[] }> = [];
  for (const [index, spec] of COHORTS.entries()) {
    const existing = await CohortGroupModel.findOne({ cohortCode: spec.code }).lean();
    const group = existing ?? (await createCohort({ cohortCode: spec.code }, superAdmin));
    console.log(`รุ่น ${spec.code}: ${existing ? "มีอยู่แล้ว" : "สร้างใหม่"} — กำลังเพิ่มสมาชิก ${spec.members} คน`);
    const members = await seedCohortPeople(group, spec.members, index * 9);
    await seedCohortMoney(group, members, now);
    seeded.push({ group, members });
  }

  console.log("กำลังสร้างรายการเก็บเงินข้ามรุ่น…");
  await seedBatch(superAdmin, seeded, now);

  const groupIds = seeded.map((s) => s.group._id);
  await applyBackdates(groupIds);
  await settleNotifications(groupIds, now);

  const [users, records, collections, payments, slips, ledger, treasury, jobs] = await Promise.all([
    UserModel.countDocuments({ googleId: { $regex: `^${DEMO_GOOGLE_ID_PREFIX}` } }),
    StudentRecordModel.countDocuments(),
    CollectionModel.countDocuments(),
    PaymentModel.countDocuments(),
    SlipSubmissionModel.countDocuments(),
    MemberBalanceLedgerModel.countDocuments(),
    TreasuryEntryModel.countDocuments(),
    NotificationJobModel.countDocuments(),
  ]);
  console.log(`เสร็จแล้ว (${dbName}):`, { users, records, collections, payments, slips, ledger, treasury, jobs });
  process.exit(0);
}

main().catch((err) => {
  console.error("Demo seed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
