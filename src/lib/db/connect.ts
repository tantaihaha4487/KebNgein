import mongoose from "mongoose";

declare global {
  var __kebngeinMongooseConn: {
    conn: typeof mongoose | null;
    promise: Promise<typeof mongoose> | null;
  } | undefined;
}

const cached = global.__kebngeinMongooseConn ?? { conn: null, promise: null };
global.__kebngeinMongooseConn = cached;

export async function dbConnect(): Promise<typeof mongoose> {
  if (cached.conn) return cached.conn;

  // In DB-backed unit tests, tests/setup/test-db.ts's connectTestDb() connects
  // this same default mongoose connection to MONGODB_TEST_URI before any lib
  // code runs. Reuse it here instead of racing mongoose.connect() a second
  // time with MONGODB_URI — Mongoose throws on openUri() against an already-
  // active connection with a different connection string.
  if (mongoose.connection.readyState === 1) {
    cached.conn = mongoose;
    return cached.conn;
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error(
      "MONGODB_URI is not set. Add it to your .env file before starting the app."
    );
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 8000,
      })
      .then((m) => m);
  }

  try {
    cached.conn = await cached.promise;
  } catch (err) {
    cached.promise = null;
    throw err;
  }

  return cached.conn;
}
