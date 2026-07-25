import { TIMEZONE } from "@/lib/constants";

/** `HH:MM`, 24-hour. Same shape the settings API validates before persisting. */
const TIME_OF_DAY = /^([01]\d|2[0-3]):([0-5]\d)$/;

const partsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

type WallClock = { year: number; month: number; day: number; hour: number; minute: number; second: number };

/** The wall-clock reading an `Asia/Bangkok` clock shows at `instant`. */
function wallClockAt(instant: Date): WallClock {
  const parts: Record<string, string> = {};
  for (const { type, value } of partsFormatter.formatToParts(instant)) {
    parts[type] = value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    // Intl renders midnight as "24" in some ICU versions with hour12:false.
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/**
 * How far ahead of UTC the zone is at `instant`, in milliseconds.
 *
 * Derived rather than hardcoded: `TIMEZONE` is a setting, and while Bangkok has been a
 * fixed UTC+7 with no DST since 1920, nothing in this file should be the reason that stops
 * being true elsewhere.
 */
function zoneOffsetMs(instant: Date): number {
  const w = wallClockAt(instant);
  const asIfUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  // Both sides are truncated to whole seconds, so drop the sub-second part of `instant` too.
  return asIfUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The next instant at which the `Asia/Bangkok` clock reads `timeOfDay`, at or after `from`.
 *
 * Used to hold a recurring collection's notices until the hour an admin chose rather than
 * firing them the moment the nightly cron generates the collection. "At or after" means a
 * cycle that runs exactly at the send time sends immediately; one that runs a minute later
 * waits until tomorrow, which is what "ส่งเวลา 08:00 น." means to the person who set it.
 *
 * Falls back to `from` on a malformed time, so a bad settings value can only ever make a
 * notice send early — never strand it in a queue forever.
 */
export function nextSendTime(timeOfDay: string, from: Date = new Date()): Date {
  const match = TIME_OF_DAY.exec(timeOfDay);
  if (!match) return from;

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  const offset = zoneOffsetMs(from);
  const w = wallClockAt(from);
  const today = Date.UTC(w.year, w.month - 1, w.day, hour, minute) - offset;
  if (today >= from.getTime()) return new Date(today);

  // Same wall-clock time tomorrow. Built from the incremented calendar day rather than
  // "+24h" so a zone that did shift its offset overnight still lands on the right hour.
  const tomorrow = new Date(today + 24 * 60 * 60 * 1000);
  const wt = wallClockAt(tomorrow);
  return new Date(Date.UTC(wt.year, wt.month - 1, wt.day, hour, minute) - zoneOffsetMs(tomorrow));
}
