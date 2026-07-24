import type { DefaultSession } from "next-auth";
import type { UserRole, UserStatus } from "@/lib/constants";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: UserRole;
      status: UserStatus;
      studentRecordId: string | null;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid: string;
    role: UserRole;
    status: UserStatus;
    studentRecordId: string | null;
  }
}
