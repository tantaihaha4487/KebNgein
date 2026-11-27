import { apiAdminCohortTreasuryEntriesRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { readFormBody, UPLOAD_FORM_OVERHEAD_BYTES } from "@/lib/http/request-body";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { writeAuditLog } from "@/lib/audit/log";
import { createTreasuryEntry } from "@/lib/treasury/entries";
import { validateReceiptFile } from "@/lib/validation/slip-upload";
import { validateTreasuryEntryInput } from "@/lib/validation/treasury-entry";
import { RECEIPT_MAX_SIZE_BYTES } from "@/lib/constants";
import { deleteReceiptFile, uploadReceiptFile } from "@/lib/storage/gridfs";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

export async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  let groupId: string;
  try {
    const context = await requireCohortAdminForRoute(params);
    admin = context.user;
    groupId = context.groupId;
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const bodyRead = await readFormBody(request, RECEIPT_MAX_SIZE_BYTES + UPLOAD_FORM_OVERHEAD_BYTES);
  if (!bodyRead.ok) return bodyRead.response;
  const formData = bodyRead.value;
  const receiptValue = formData.get("receipt");
  if (receiptValue !== null && !(receiptValue instanceof File)) {
    return NextResponse.json({ error: messages.error }, { status: 400 });
  }

  const validation = validateTreasuryEntryInput({
    entryType: formData.get("entryType"),
    title: formData.get("title"),
    amountBaht: Number(formData.get("amountBaht")),
    occurredOn: formData.get("occurredOn"),
    note: formData.get("note"),
  });
  if (!validation.valid) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  let receiptFileId: mongoose.Types.ObjectId | null = null;
  let receiptMimeType: string | null = null;
  let receiptFileSize: number | null = null;

  if (receiptValue instanceof File) {
    if (receiptValue.size > RECEIPT_MAX_SIZE_BYTES) return NextResponse.json({ error: messages.error2 }, { status: 413 });
    const buffer = Buffer.from(await receiptValue.arrayBuffer());
    const receiptValidation = await validateReceiptFile(buffer);
    if (!receiptValidation.valid) {
      return NextResponse.json(
        { error: receiptValidation.error },
        { status: buffer.byteLength > RECEIPT_MAX_SIZE_BYTES ? 413 : 400 }
      );
    }
    receiptFileId = await uploadReceiptFile(buffer, receiptValue.name || "receipt", receiptValidation.mimeType);
    receiptMimeType = receiptValidation.mimeType;
    receiptFileSize = buffer.byteLength;
  }

  let entry;
  try {
    entry = await createTreasuryEntry({
      ...validation.value,
      groupId,
      receiptFileId,
      receiptMimeType,
      receiptFileSize,
      createdBy: admin.id,
    });
  } catch (err) {
    if (receiptFileId) {
      try {
        await deleteReceiptFile(receiptFileId);
      } catch {
        // Best effort only: the database insert error is the useful failure to report.
      }
    }
    throw err;
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "treasury",
    action: "entry_created",
    entityType: "TreasuryEntry",
    entityId: String(entry._id),
    metadata: {
      entryType: entry.entryType,
      amountSatang: entry.amountSatang,
      title: entry.title,
    },
  });

  return NextResponse.json({ ok: true, entryId: String(entry._id) }, { status: 201 });
}
