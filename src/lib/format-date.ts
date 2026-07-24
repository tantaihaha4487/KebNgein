import { TIMEZONE } from "@/lib/constants";

const dateTimeFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: TIMEZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

/** Always renders in Asia/Bangkok — never the server's local zone. */
export function formatDateTime(value: Date | string): string {
  return dateTimeFormatter.format(new Date(value));
}
