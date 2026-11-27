import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { dbConnect } from "@/lib/db/connect";

export type RateLimitPolicyName =
  | "slipUpload"
  | "memberMutation"
  | "adminMutation"
  | "slipApiTest"
  | "fileDownload"
  | "adminExportImport"
  | "securityAlert";

type PolicyConfig = {
  points: number;
  duration: number;
  keyPrefix: string;
};

const POLICIES: Record<RateLimitPolicyName, PolicyConfig> = {
  slipUpload: { points: 5, duration: 60, keyPrefix: "rl_slip_upload" },
  memberMutation: { points: 15, duration: 60, keyPrefix: "rl_member_mut" },
  adminMutation: { points: 30, duration: 60, keyPrefix: "rl_admin_mut" },
  slipApiTest: { points: 5, duration: 60, keyPrefix: "rl_slip_api_test" },
  fileDownload: { points: 60, duration: 60, keyPrefix: "rl_file_download" },
  adminExportImport: { points: 10, duration: 60, keyPrefix: "rl_admin_exp_imp" },
  securityAlert: { points: 3, duration: 3600, keyPrefix: "rl_sec_alert" },
};

type RateLimitDoc = {
  _id: string;
  count: number;
  expireAt: Date;
};

const ensuredIndexByDb = new Map<string, Promise<void>>();
const memoryStore = new Map<string, { count: number; expiresAtMs: number }>();
let forceMemoryMode = false;
let memoryPointsOverrides: Partial<Record<RateLimitPolicyName, number>> = {};

function getRateLimitDbName(): string {
  const configured = process.env.RATE_LIMIT_DB_NAME?.trim();
  if (configured) return configured;

  // In test runs, stay inside the active test database so teardown drops everything cleanly.
  const activeDbName = mongoose.connection.db?.databaseName;
  if (activeDbName && /test/i.test(activeDbName)) {
    return activeDbName;
  }
  return "kebngein_ratelimit";
}

const LEGACY_RATE_LIMIT_INDEXES = ["key_1", "expire_-1"] as const;

function ensureTtlIndex(dbName: string): Promise<void> {
  const existing = ensuredIndexByDb.get(dbName);
  if (existing) return existing;

  const promise = (async () => {
    const client = mongoose.connection.getClient();
    const collection = client.db(dbName).collection<RateLimitDoc>("rate_limits");
    await collection.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
    // Legacy `rate-limiter-flexible` left a unique `key_1` index that rejects
    // new `{ _id, count, expireAt }` documents on `{ key: null }`.
    const indexes = await collection.indexes().catch(() => []);
    for (const legacyName of LEGACY_RATE_LIMIT_INDEXES) {
      if (indexes.some((index) => index.name === legacyName)) {
        await collection.dropIndex(legacyName).catch((err) => {
          if ((err as { code?: number })?.code !== 27) throw err;
        });
      }
    }
  })().catch((err) => {
    ensuredIndexByDb.delete(dbName);
    throw err;
  });

  ensuredIndexByDb.set(dbName, promise);
  return promise;
}

function consumeInMemory(
  bucketKey: string,
  windowEndMs: number
): number {
  const now = Date.now();
  const existing = memoryStore.get(bucketKey);
  if (!existing || existing.expiresAtMs <= now) {
    memoryStore.set(bucketKey, { count: 1, expiresAtMs: windowEndMs });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

async function consumeInMongo(
  bucketKey: string,
  windowEndMs: number
): Promise<number> {
  await dbConnect();
  const dbName = getRateLimitDbName();
  await ensureTtlIndex(dbName);

  const client = mongoose.connection.getClient();
  const collection = client.db(dbName).collection<RateLimitDoc>("rate_limits");
  const result = await collection.findOneAndUpdate(
    { _id: bucketKey },
    {
      $inc: { count: 1 },
      $setOnInsert: { expireAt: new Date(windowEndMs) },
    },
    { upsert: true, returnDocument: "after" }
  );

  return result?.count ?? 1;
}

/**
 * Enforces a per-user/key fixed-window rate limit backed by MongoDB (`kebngein_ratelimit.rate_limits`)
 * so ephemeral counters never pollute `KebNgein.*` backup oplog checks.
 * Returns null if allowed, or a 429 NextResponse with Retry-After when exceeded.
 */
export async function enforceRateLimit(
  policyName: RateLimitPolicyName,
  key: string
): Promise<Response | null> {
  if (process.env.DISABLE_RATE_LIMIT === "true" && process.env.NODE_ENV !== "production") {
    return null;
  }

  const config = POLICIES[policyName];
  const points = (forceMemoryMode && memoryPointsOverrides[policyName]) || config.points;
  const windowMs = config.duration * 1000;
  const nowMs = Date.now();
  const windowId = Math.floor(nowMs / windowMs);
  const windowEndMs = (windowId + 1) * windowMs;
  const bucketKey = `${config.keyPrefix}:${key}:${windowId}`;

  const useMemory = forceMemoryMode || process.env.RATE_LIMIT_STORE === "memory";
  const count = useMemory
    ? consumeInMemory(bucketKey, windowEndMs)
    : await consumeInMongo(bucketKey, windowEndMs);

  if (count > points) {
    const retryAfterSec = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
    return NextResponse.json(
      { error: "ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง" },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSec),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  return null;
}

export function resetRateLimitersForTest(options?: {
  useMemory?: boolean;
  pointsOverride?: Partial<Record<RateLimitPolicyName, number>>;
}) {
  ensuredIndexByDb.clear();
  memoryStore.clear();
  forceMemoryMode = Boolean(options?.useMemory);
  memoryPointsOverrides = options?.pointsOverride ?? {};
}
