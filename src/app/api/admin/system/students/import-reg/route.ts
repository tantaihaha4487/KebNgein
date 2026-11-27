import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { readFormBody, UPLOAD_FORM_OVERHEAD_BYTES } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { commitRegRosterImport, planRegRosterImport } from "@/lib/students/reg-roster-import";
import { parseRegRoster, REG_ROSTER_MAX_BYTES } from "@/lib/validation/reg-roster";

/**
 * Imports the roster file downloaded from UBU REG (requirement §11.3.1).
 * `intent=preview` returns what would happen; `intent=import` re-parses and
 * re-plans the same file on the server, then inserts only new students.
 */
export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  try {
    admin = await requireSuperAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const rateLimited = await enforceRateLimit("adminExportImport", admin.id);
  if (rateLimited) return rateLimited;

  const bodyRead = await readFormBody(request, REG_ROSTER_MAX_BYTES + UPLOAD_FORM_OVERHEAD_BYTES);
  if (!bodyRead.ok) {
    const error = (await bodyRead.response.json()) as { error: string };
    return NextResponse.json({ errors: [{ row: 0, message: error.error }] }, { status: bodyRead.response.status });
  }
  const formData = bodyRead.value;
  const intent = formData.get("intent");
  if (intent !== "preview" && intent !== "import") {
    return NextResponse.json({ errors: [{ row: 0, message: "คำขอไม่ถูกต้อง" }] }, { status: 400 });
  }
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ errors: [{ row: 0, message: "กรุณาเลือกไฟล์จาก REG" }] }, { status: 400 });
  }
  if (file.size > REG_ROSTER_MAX_BYTES) {
    return NextResponse.json({ errors: [{ row: 0, message: "ไฟล์ต้องมีขนาดไม่เกิน 5 MB" }] }, { status: 413 });
  }

  const parsed = parseRegRoster(new Uint8Array(await file.arrayBuffer()));
  if (!parsed.ok) return NextResponse.json({ errors: parsed.errors }, { status: 400 });

  const planned = await planRegRosterImport(parsed.rows);
  if (!planned.ok) return NextResponse.json({ errors: planned.errors }, { status: 400 });

  if (intent === "preview") {
    return NextResponse.json({
      ok: true,
      program: parsed.program,
      entryYear: parsed.entryYear,
      ...planned.plan,
    });
  }

  const result = await commitRegRosterImport(planned.plan, { id: admin.id, email: admin.email ?? "" });
  return NextResponse.json({ ok: true, ...result });
}
