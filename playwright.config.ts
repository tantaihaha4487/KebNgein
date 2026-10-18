import { defineConfig, devices } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

function loadEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const result: Record<string, string> = {};
  for (const line of readFileSync(filePath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    result[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return result;
}

const testEnv = loadEnvFile(path.join(__dirname, ".env.test"));
const baseURL = testEnv.APP_URL ?? "http://localhost:3000";

// Also apply to this process (and the worker processes forked from it) so
// spec files can read e.g. MONGODB_TEST_URI directly for DB fixture setup,
// not just the spawned webServer.
Object.assign(process.env, testEnv);

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"] },
    },
  ],
  webServer: {
    command: "bun run dev",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      ...testEnv,
      // E2E fixture helpers and the spawned app must use the same isolated DB.
      // Keep MONGODB_TEST_URI distinct in the Playwright process for unit-test safety.
      MONGODB_URI: testEnv.MONGODB_TEST_URI ?? testEnv.MONGODB_URI,
    },
  },
});
