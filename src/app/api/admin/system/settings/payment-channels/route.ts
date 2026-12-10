import { createPaymentChannelsHandlers } from "./handler";

const handlers = createPaymentChannelsHandlers();

export const GET = handlers.GET;
export const PATCH = handlers.PATCH;
