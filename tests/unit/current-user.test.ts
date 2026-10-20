import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import type { Session } from "next-auth";
import { UserModel } from "@/lib/db/models";
import { resolveCurrentSessionUser } from "@/lib/auth/current-user";
import { AuthorizationError } from "@/lib/auth/authorization-error";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

describe("current authority for an existing JWT identity", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users"));

  test("a renewed old claim cannot preserve demotion, disabled status or old linkage", async () => {
    const user = await UserModel.create({ googleId: "authority-fixture", email: "authority@ubu.ac.th", name: "fixture", isSuperAdmin: true, superAdminSource: "ui", groupId: TEST_GROUP_ID, status: "active" });
    const old = { id: String(user._id), role: "admin", status: "active", studentRecordId: null } as Session["user"];
    const studentRecordId = new mongoose.Types.ObjectId();
    await UserModel.findByIdAndUpdate(user._id, { $set: { isSuperAdmin: false, superAdminSource: null, status: "disabled", studentRecordId } });
    const current = await resolveCurrentSessionUser(old);
    assert.equal(current.role, "member");
    assert.equal(current.status, "disabled");
    assert.equal(current.studentRecordId, String(studentRecordId));
  });

  test("deleted or malformed JWT identities fail closed", async () => {
    for (const id of [String(new mongoose.Types.ObjectId()), "", "not-an-id"]) {
      await assert.rejects(resolveCurrentSessionUser({ id } as Session["user"]), (error: unknown) => error instanceof AuthorizationError && error.status === 401);
    }
  });
});
