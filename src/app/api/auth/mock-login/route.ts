import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { encode } from "next-auth/jwt";
import { z } from "zod";
import { isMockAuthAllowed } from "@/lib/auth/mock-auth";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { USER_ROLES, USER_STATUSES } from "@/lib/constants";

const bodySchema = z.object({
  email: z.string().email(),
  name: z.string().default("Mock User"),
  role: z.enum(USER_ROLES).default("member"),
  status: z.enum(USER_STATUSES).default("active"),
  studentRecordId: z.string().nullable().default(null),
});

const isSecure = (process.env.APP_URL ?? "").startsWith("https://");
const SESSION_COOKIE_NAME = isSecure
  ? "__Secure-authjs.session-token"
  : "authjs.session-token";

export async function POST(request: Request) {
  // 404 (not 403) so this route is indistinguishable from "doesn't exist" outside test env.
  if (!isMockAuthAllowed()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const json = bodyRead.value;
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { email, name, role, status, studentRecordId } = parsed.data;
  const isSuperAdmin = role === "admin";

  await dbConnect();
  const user = await UserModel.findOneAndUpdate(
    { email: email.toLowerCase(), isMockUser: true },
    {
      $set: {
        email: email.toLowerCase(),
        name,
        isSuperAdmin,
        superAdminSource: isSuperAdmin ? "ui" : null,
        isGroupAdmin: false,
        groupId: null,
        status,
        studentRecordId,
        emailVerified: true,
        lastLoginAt: new Date(),
      },
      $setOnInsert: {
        googleId: `mock-${email.toLowerCase()}`,
        isMockUser: true,
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "AUTH_SECRET not configured" }, { status: 500 });
  }

  const token = await encode({
    secret,
    salt: SESSION_COOKIE_NAME,
    token: {
      uid: String(user._id),
      role: user.isSuperAdmin || user.isGroupAdmin ? "admin" : "member",
      isSuperAdmin: user.isSuperAdmin,
      isGroupAdmin: user.isGroupAdmin,
      groupId: user.groupId ? String(user.groupId) : null,
      status: user.status,
      studentRecordId: user.studentRecordId ? String(user.studentRecordId) : null,
      name: user.name,
      email: user.email,
      picture: null,
      sub: user.googleId,
    },
  });

  const response = NextResponse.json({ ok: true, userId: String(user._id) });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure,
    path: "/",
    maxAge: 12 * 60 * 60,
  });
  return response;
}
