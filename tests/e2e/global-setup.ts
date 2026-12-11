import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { chromium, request, type FullConfig } from "@playwright/test";
import mongoose from "mongoose";
import { CohortGroupModel } from "@/lib/db/models";
import { assertSafeTestUri } from "./helpers/db";

const APP_DIR = path.join(__dirname, "..", "..", "src", "app");
const DUMMY_OBJECT_ID = "000000000000000000000000";
const WARMUP_EMAIL = "e2e-warmup-admin@ubu.ac.th";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const API_WARMUP_ATTEMPTS = 3;
const API_WARMUP_RETRY_DELAYS_MS = [250, 750];
const API_WARMUP_TIMEOUT_MS = 60_000;
const WARMUP_CROSS_SITE_ORIGIN = "https://e2e-warmup.invalid";

/**
 * Specs only ever touch their own randomly-named fixtures, and several never delete
 * their mock users — so the shared E2E database grew by dozens of users per run until
 * /admin/[cohort]/members rendered hundreds of rows and its navigations outran Playwright's
 * timeouts. This runs once, before any worker starts, so emptying it here can't race a
 * spec the way per-test collection clearing would.
 *
 * Documents are deleted, not the database dropped: the dev server may already be up and
 * Mongoose only builds its unique indexes once per process, and those indexes are what
 * the idempotency paths under test rely on.
 */
async function emptyTestDatabase(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    const db = mongoose.connection.db!;
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();
    for (const { name } of collections) {
      if (!name.startsWith("system.")) await db.collection(name).deleteMany({});
    }
  } finally {
    await mongoose.disconnect();
  }
}

async function deleteWarmupUser(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await mongoose.connection.db!.collection("users").deleteOne({ email: WARMUP_EMAIL, isMockUser: true });
  } finally {
    await mongoose.disconnect();
  }
}

async function seedTestCohort(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await CohortGroupModel.create({ cohortCode: "65", status: "active" });
  } finally {
    await mongoose.disconnect();
  }
}

/** Every page and route handler under src/app, as concrete URLs (dynamic segments → a dummy id). */
function discoverRoutes() {
  const pages: string[] = [];
  const handlers: { url: string; methods: string[] }[] = [];
  const walk = (dir: string, segments: string[]) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        // Parallel slots only render intercepted navigations, which have no URL of their own.
        if (entry.startsWith("@")) continue;
        // Route groups don't appear in the URL; dynamic and catch-all segments get a placeholder.
        const segment = /^\(.*\)$/.test(entry)
          ? null
          : entry === "[cohort]"
            ? "65"
            : entry.replace(/^\[\.{0,3}.*\]$/, DUMMY_OBJECT_ID);
        walk(full, segment ? [...segments, segment] : segments);
      } else if (entry === "page.tsx" || entry === "route.ts") {
        const url = `/${segments.join("/")}`;
        if (entry === "page.tsx") pages.push(url);
        else {
          const source = readFileSync(full, "utf8");
          const methods = [...source.matchAll(/export (?:async function|const) (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
          handlers.push({ url, methods });
        }
      }
    }
  };
  walk(APP_DIR, []);
  return { pages, handlers };
}

async function waitForServer(baseURL: string) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(baseURL, { redirect: "manual" })).status < 500) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`E2E warm-up: ${baseURL} did not come up within 120s`);
}

function isSafeMethod(method: string) {
  return SAFE_METHODS.has(method.toUpperCase());
}

function describeError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function warmApiRoute(api: Awaited<ReturnType<typeof request.newContext>>, baseURL: string, url: string, method: string) {
  let lastFailure = "unknown failure";
  const unsafe = !isSafeMethod(method);

  for (let attempt = 0; attempt < API_WARMUP_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, API_WARMUP_RETRY_DELAYS_MS[attempt - 1]));
    }

    try {
      const response = await api.fetch(url, {
        method,
        maxRedirects: 0,
        failOnStatusCode: false,
        timeout: API_WARMUP_TIMEOUT_MS,
        // Every state-changing route performs this CSRF check before reading a
        // body or touching the database. The deliberately foreign origin makes
        // POST/PATCH/DELETE warm-ups read-only while still compiling that method.
        ...(unsafe
          ? {
              headers: {
                origin: WARMUP_CROSS_SITE_ORIGIN,
                "sec-fetch-site": "cross-site",
              },
            }
          : {}),
      });
      const status = response.status();
      const contentType = response.headers()["content-type"]?.toLowerCase() ?? "";
      const body = status === 404 || status >= 500 ? await response.text().catch(() => "") : "";
      const jsonResponse = contentType.includes("application/json") || /^\s*[\[{]/.test(body);
      const nextHtmlRouteFailure =
        !jsonResponse &&
        (status === 404 || status >= 500) &&
        (contentType.includes("text/html") || /<!doctype html|<html|_not-found|404/i.test(body));

      if (!nextHtmlRouteFailure) return;

      lastFailure = `Next returned HTML ${status} (${body.replace(/\s+/g, " ").trim().slice(0, 180) || "empty body"})`;
    } catch (error) {
      lastFailure = `request error: ${describeError(error)}`;
    }
  }

  throw new Error(
    `E2E warm-up: ${method} ${baseURL}${url} did not register after ${API_WARMUP_ATTEMPTS} attempts; ${lastFailure}`
  );
}

/**
 * `next dev` compiles each route — server and client — on its first request. With four
 * workers starting at once, those first hits landed mid-test: dialogs whose trigger hadn't
 * hydrated yet, links that hadn't wired up client navigation, API routes compiling behind
 * a 5s assertion. Which tests failed changed every run. Compiling everything up front,
 * serially, before any worker starts takes that cost out of every test's timing.
 *
 * API routes are hit with no cookies and no body. Safe methods compile directly;
 * state-changing methods carry a foreign Origin so the app's CSRF guard rejects
 * them before auth, body parsing, or database writes. Nothing is created or changed.
 */
async function warmUpRoutes(baseURL: string) {
  const { pages, handlers } = discoverRoutes();

  const api = await request.newContext({ baseURL });
  try {
    for (const { url, methods } of handlers) {
      // Auth.js logs every unparseable action as an error; the mock login below compiles it anyway.
      if (url.startsWith("/api/auth/")) continue;
      for (const method of methods) {
        await warmApiRoute(api, baseURL, url, method);
      }
    }
  } finally {
    await api.dispose();
  }

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL });
    const login = await context.request.post("/api/auth/mock-login", {
      data: { email: WARMUP_EMAIL, name: "E2E Warm-up Admin", role: "admin", status: "active" },
    });
    if (!login.ok()) throw new Error(`E2E warm-up: mock login failed with ${login.status()}`);
    const page = await context.newPage();
    for (const url of pages) {
      // `load` waits for the page's client chunks, which is the compile the tests were paying for.
      await page.goto(url, { waitUntil: "load", timeout: 120_000 }).catch(() => {});
    }
  } finally {
    await browser.close();
  }
}

export default async function globalSetup(config: FullConfig) {
  const uri = process.env.MONGODB_TEST_URI;
  assertSafeTestUri(uri);
  await emptyTestDatabase(uri);
  await seedTestCohort(uri);

  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error("E2E warm-up: no baseURL configured");
  await waitForServer(baseURL);
  try {
    await warmUpRoutes(baseURL);
  } finally {
    await deleteWarmupUser(uri);
  }
}
