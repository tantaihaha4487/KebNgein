import { z } from "zod";
import { REPORT_CATEGORIES, REPORT_FILTERS, REPORT_STATUSES } from "./contract";

export const reportId = z.string().regex(/^[0-9a-f]{24}$/i);
export const reportFilterSchema = z.enum(REPORT_FILTERS);

export const createReportInput = z.strictObject({
  category: z.enum(REPORT_CATEGORIES),
  details: z.string().trim().min(1).max(2000),
  paymentId: reportId.optional(),
});

export const memberReplyInput = z.strictObject({
  reply: z.string().trim().min(1).max(1000),
});

export const updateReportInput = z.strictObject({
  status: z.enum(REPORT_STATUSES),
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  reply: z.string().trim().max(1000).optional(),
});

// A full 2,000-character report encoded with JSON unicode escapes still fits.
const MAX_REPORT_REQUEST_BYTES = 16 * 1024;

export async function readReportJson(request: Request): Promise<unknown> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      total += value.byteLength;
      if (total > MAX_REPORT_REQUEST_BYTES) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
