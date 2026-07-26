import { TIMEZONE } from "@/lib/constants";

const dateTimeFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: TIMEZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

const dateFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: TIMEZONE,
  dateStyle: "medium",
});

/** Always renders in Asia/Bangkok — never the server's local zone. */
export function formatDateTime(value: Date | string): string {
  return dateTimeFormatter.format(new Date(value));
}

/** Formats a calendar date without inventing a time for date-only records. */
export function formatDate(value: Date | string): string {
  return dateFormatter.format(new Date(value));
}
