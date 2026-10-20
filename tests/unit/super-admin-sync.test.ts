import assert from "node:assert/strict";
import test from "node:test";
import { syncSuperAdminFlags } from "@/lib/auth/super-admin-sync";

test("ADMIN_EMAILS grants environment-sourced super-admin status", () => {
  assert.deepEqual(
    syncSuperAdminFlags("ADMIN@ubu.ac.th", { isSuperAdmin: false, superAdminSource: null }, new Set(["admin@ubu.ac.th"])),
    { isSuperAdmin: true, superAdminSource: "env" }
  );
});

test("removing an environment email removes only its environment-sourced appointment", () => {
  assert.deepEqual(
    syncSuperAdminFlags("admin@ubu.ac.th", { isSuperAdmin: true, superAdminSource: "env" }, new Set()),
    { isSuperAdmin: false, superAdminSource: null }
  );
  assert.deepEqual(
    syncSuperAdminFlags("admin@ubu.ac.th", { isSuperAdmin: true, superAdminSource: "ui" }, new Set()),
    { isSuperAdmin: true, superAdminSource: "ui" }
  );
  assert.deepEqual(
    syncSuperAdminFlags("admin@ubu.ac.th", { isSuperAdmin: true, superAdminSource: "ui" }, new Set(["admin@ubu.ac.th"])),
    { isSuperAdmin: true, superAdminSource: "ui" }
  );
});
