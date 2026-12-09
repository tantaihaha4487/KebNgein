import { Schema } from "mongoose";
import { PAYMENT_DESTINATION_SOURCES } from "@/lib/payment-destination/types";

/** Payment channels frozen on a newly issued collection (issue #25). */
export const paymentDestinationSnapshotSchema = new Schema({
  source: { type: String, enum: PAYMENT_DESTINATION_SOURCES, required: true },
  promptPayEnabled: { type: Boolean, required: true },
  promptPayId: { type: String, default: "" },
  promptPayRecipientName: { type: String, default: "" },
  bankTransferEnabled: { type: Boolean, required: true },
  bankName: { type: String, default: "" },
  bankAccountNumber: { type: String, default: "" },
  bankAccountName: { type: String, default: "" },
}, { _id: false });
