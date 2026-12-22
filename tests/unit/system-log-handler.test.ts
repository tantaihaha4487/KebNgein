import assert from "node:assert/strict";
import test from "node:test";
import { createSystemLogsGetHandler } from "@/app/api/admin/system/logs/handler";
import { AuthorizationError } from "@/lib/auth/session";
import { AuditLogModel, CohortGroupModel } from "@/lib/db/models";

test("system logs deny a non-super-admin before connecting or querying", async (t) => {
  const find = t.mock.method(AuditLogModel, "find", () => { throw new Error("audit find must not run"); });
  const count = t.mock.method(AuditLogModel, "countDocuments", () => { throw new Error("audit count must not run"); });
  const findCohort = t.mock.method(CohortGroupModel, "findOne", () => { throw new Error("cohort query must not run"); });
  let connected = false;
  const handle = createSystemLogsGetHandler({
    authorize: async () => { throw new AuthorizationError("forbidden", 403); },
    connect: async () => { connected = true; throw new Error("connection must not run"); },
  });
  const response = await handle(new Request("http://localhost/api/admin/system/logs?cohort=69&q=demo"));
  assert.equal(response.status, 403);
  assert.match(response.headers.get("cache-control") ?? "", /\bno-store\b/);
  assert.equal(connected, false);
  assert.equal(find.mock.callCount(), 0);
  assert.equal(count.mock.callCount(), 0);
  assert.equal(findCohort.mock.callCount(), 0);
});
