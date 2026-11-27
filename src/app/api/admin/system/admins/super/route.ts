import { apiAdminSystemAdminsSuperRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { appointSuperAdmin } from "@/lib/admin-roles";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readJsonBody } from "@/lib/http/request-body";
import { authorizeSystemSuperAdmin, systemServiceError } from "../../route-helpers";

export async function GET(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2) return NextResponse.json({ users: [] });
  await dbConnect();
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const users = await UserModel.find({
    status: "active",
    isSuperAdmin: { $ne: true },
    $or: [{ email: { $regex: escaped, $options: "i" } }, { name: { $regex: escaped, $options: "i" } }],
  }).select("name email emailVerified status").sort({ name: 1, email: 1 }).limit(20).lean();
  return NextResponse.json({ users: users.map((user) => ({ id: String(user._id), name: user.name, email: user.email, emailVerified: Boolean(user.emailVerified) })) });
}

export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const targetUserId = (bodyRead.value as { targetUserId?: unknown }).targetUserId;
  if (typeof targetUserId !== "string") return NextResponse.json({ error: messages.pleaseError }, { status: 400 });
  try {
    await appointSuperAdmin(targetUserId, { id: admin.id, email: admin.email ?? "" });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const handled = systemServiceError(error);
    if (handled) return handled;
    throw error;
  }
}

export async function HEAD(request: Request) {
  const result = await GET(request);
  return new Response(null, { status: result.status, headers: result.headers });
}
