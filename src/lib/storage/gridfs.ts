import { GridFSBucket, ObjectId } from "mongodb";
import { dbConnect } from "@/lib/db/connect";

async function getBucket(bucketName: string): Promise<GridFSBucket> {
  const mongoose = await dbConnect();
  const db = mongoose.connection.db;
  if (!db) throw new Error("gridfs: no active database connection");
  return new GridFSBucket(db, { bucketName });
}

/** Uploads a slip file's bytes to the "slips" GridFS bucket, returning the new file's ObjectId. */
export async function uploadSlipFile(
  buffer: Buffer,
  filename: string,
  contentType: string
): Promise<ObjectId> {
  const bucket = await getBucket("slips");
  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(filename, { metadata: { contentType } });
    uploadStream.once("error", reject);
    uploadStream.once("finish", () => resolve(uploadStream.id as ObjectId));
    uploadStream.end(buffer);
  });
}

/** Removes a just-uploaded file when a later payment CAS loses to another state change. */
export async function deleteSlipFile(fileId: ObjectId | string): Promise<void> {
  const bucket = await getBucket("slips");
  const id = typeof fileId === "string" ? new ObjectId(fileId) : fileId;
  await bucket.delete(id);
}

export type SlipFile = {
  buffer: Buffer;
  contentType: string;
};

/** Reads a slip file's full bytes back out of GridFS, or null if the file doesn't exist. */
export async function downloadSlipFile(fileId: ObjectId | string): Promise<SlipFile | null> {
  const bucket = await getBucket("slips");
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

/** Uploads a receipt file's bytes to the separate "receipts" GridFS bucket. */
export async function uploadReceiptFile(
  buffer: Buffer,
  filename: string,
  contentType: string
): Promise<ObjectId> {
  const bucket = await getBucket("receipts");
  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(filename, { metadata: { contentType } });
    uploadStream.once("error", reject);
    uploadStream.once("finish", () => resolve(uploadStream.id as ObjectId));
    uploadStream.end(buffer);
  });
}

/** Reads a receipt file's full bytes back out of the separate "receipts" bucket. */
export async function downloadReceiptFile(fileId: ObjectId | string): Promise<SlipFile | null> {
  const bucket = await getBucket("receipts");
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

  return { buffer: Buffer.concat(chunks), contentType };
}

/** Deletes a receipt file from the separate "receipts" bucket. */
export async function deleteReceiptFile(fileId: ObjectId | string): Promise<void> {
  const bucket = await getBucket("receipts");
  const id = typeof fileId === "string" ? new ObjectId(fileId) : fileId;
  await bucket.delete(id);
}
