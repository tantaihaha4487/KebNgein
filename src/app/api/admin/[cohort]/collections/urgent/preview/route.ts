import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { getEligibleMembers } from "@/lib/billing/collection-snapshot";
import { validateUrgentCollectionInput } from "@/lib/billing/validate-urgent-collection-input";
import { getSettings } from "@/lib/settings/get-settings";
import { getCohortSettings } from "@/lib/cohorts";
import { renderEmailTemplate } from "@/lib/email/template";
import { satangToBaht } from "@/lib/validation/amount";
import { maskPromptPayId } from "@/lib/validation/promptpay-id";
import { formatDateTime } from "@/lib/format-date";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Requirement §14.2: confirmation summary — member count, total, due date, reason, email preview. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let groupId: string;
  try {
    const context = await requireCohortAdminForRoute(params);
    groupId = context.groupId;
    if (context.cohort.status === "archived") {
      return NextResponse.json(
        { error: "รุ่นนี้ปิดการใช้งานแล้ว ไม่สามารถสร้างรายการเรียกเงินใหม่ได้" },
        { status: 409 }
      );
    }
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const body = bodyRead.value;
  const parsed = validateUrgentCollectionInput(body);
  if (!parsed.valid) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const [members, cohortSettings, systemSettings] = await Promise.all([
    getEligibleMembers(groupId), getCohortSettings(groupId), getSettings(),
  ]);

  const amountLabel = satangToBaht(parsed.value.amountSatang).toFixed(2);
  const emailPreview = renderEmailTemplate(cohortSettings.emailTemplateSubject, cohortSettings.emailTemplateBody, {
    memberName: "(ชื่อสมาชิกแต่ละคน)",
    amount: amountLabel,
    originalAmount: amountLabel,
    creditApplied: "(เครดิตคงเหลือของแต่ละคน)",
    carriedDebt: "(ยอดค้างชำระของแต่ละคน)",
    balanceApplied: "(ตามยอดคงเหลือของแต่ละคน)",
    netAmountDue: "(ตามยอดคงเหลือของแต่ละคน)",
    collectionTitle: parsed.value.title,
    reason: parsed.value.reason,
    dueDate: formatDateTime(parsed.value.dueDate),
    paymentUrl: "(ลิงก์เฉพาะของแต่ละคน)",
    promptPayId: cohortSettings.promptPayId ? maskPromptPayId(cohortSettings.promptPayId) : "(ยังไม่ได้ตั้งค่า)",
    appName: systemSettings.appDisplayName,
    cycleName: "",
    studentId: "(รหัสนักศึกษา)",
  });

  return NextResponse.json({
    memberCount: members.length,
    totalAmountSatang: parsed.value.amountSatang * members.length,
    emailPreview,
  });
}
