import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

test.describe("QA: system Super-admin HEAD API", () => {
  test.describe.configure({ mode: "serial" });

  test("returns 200 with no response body for an authorized Super admin", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const email = `e2e-qa-head-super-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email,
        name: "E2E HEAD Super admin",
        isSuperAdmin: true,
        status: "active",
      });

      const response = await context.request.head("/api/admin/system/admins/super?q=e2e-head");
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toContain("application/json");
      expect((await response.body()).length).toBe(0);
    } finally {
      await deleteMockUser(email);
    }
  });

  test("denies an anonymous HEAD request without a response body", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const anonymousContext = await context.browser().newContext({
      baseURL: process.env.APP_URL,
      storageState: { cookies: [], origins: [] },
    });
    try {
      const get = await anonymousContext.request.get("/api/admin/system/admins/super?q=e2e-head", {
        maxRedirects: 0,
      });
      expect([302, 307]).toContain(get.status());
      expect(new URL(get.headers().location ?? "", process.env.APP_URL).pathname).toBe("/");

      const head = await anonymousContext.request.head("/api/admin/system/admins/super?q=e2e-head", {
        maxRedirects: 0,
      });
      expect([302, 307]).toContain(head.status());
      expect(new URL(head.headers().location ?? "", process.env.APP_URL).pathname).toBe("/");
      expect((await head.body()).length).toBe(0);
    } finally {
      await anonymousContext.close();
    }
  });

  test("denies a signed-in non-Super user without a response body", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const email = `e2e-qa-head-member-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email,
        name: "E2E HEAD member",
        status: "active",
      });

      const response = await context.request.head("/api/admin/system/admins/super?q=e2e-head");
      expect(response.status()).toBe(403);
      expect((await response.body()).length).toBe(0);
    } finally {
      await deleteMockUser(email);
    }
  });
});
