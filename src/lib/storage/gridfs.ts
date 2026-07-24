import { GridFSBucket, ObjectId } from "mongodb";
import { dbConnect } from "@/lib/db/connect";

const BUCKET_NAME = "slips";

async function getBucket(): Promise<GridFSBucket> {
  const mongoose = await dbConnect();
  const db = mongoose.connection.db;
  if (!db) throw new Error("gridfs: no active database connection");
  return new GridFSBucket(db, { bucketName: BUCKET_NAME });
}

/** Uploads a slip file's bytes to the "slips" GridFS bucket, returning the new file's ObjectId. */
export async function uploadSlipFile(
  buffer: Buffer,
  filename: string,
  contentType: string
): Promise<ObjectId> {
  const bucket = await getBucket();
  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(filename, { metadata: { contentType } });
    uploadStream.once("error", reject);
    uploadStream.once("finish", () => resolve(uploadStream.id as ObjectId));
    uploadStream.end(buffer);
  });
}

export type SlipFile = {
  buffer: Buffer;
  contentType: string;
};

/** Reads a slip file's full bytes back out of GridFS, or null if the file doesn't exist. */
export async function downloadSlipFile(fileId: ObjectId | string): Promise<SlipFile | null> {
  const bucket = await getBucket();
  const id = typeof fileId === "string" ? new ObjectId(fileId) : fileId;

  const files = await bucket.find({ _id: id }).toArray();
  const file = files[0];
  if (!file) return null;

  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    const downloadStream = bucket.openDownloadStream(id);
    downloadStream.on("data", (chunk) => chunks.push(chunk));
    downloadStream.once("error", reject);
    downloadStream.once("end", () => resolve());
  });

  const contentType =
    typeof file.metadata?.contentType === "string" ? file.metadata.contentType : "application/octet-stream";

  return {
    buffer: Buffer.concat(chunks),
    contentType,
  };
}
