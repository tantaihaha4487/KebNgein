import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { nextSendTime } from "@/lib/notifications/send-window";

/**
 * Asia/Bangkok is UTC+7, so 08:00 Bangkok is 01:00 UTC on the same calendar day.
 * Every expectation below is written in UTC on purpose — asserting in local time would
 * pass or fail depending on the machine running the suite.
 */
describe("nextSendTime (Asia/Bangkok send window)", () => {
  test("schedules later the same day when the time has not passed yet", () => {
    // 2026-07-25 00:30 UTC = 07:30 Bangkok, before the 08:00 send time.
    const from = new Date("2026-07-25T00:30:00.000Z");
    assert.equal(nextSendTime("08:00", from).toISOString(), "2026-07-25T01:00:00.000Z");
  });

  test("rolls to the next day once the time has passed", () => {
    // 09:00 Bangkok — 08:00 is gone, so the notice waits for tomorrow morning.
    const from = new Date("2026-07-25T02:00:00.000Z");
    assert.equal(nextSendTime("08:00", from).toISOString(), "2026-07-26T01:00:00.000Z");
  });

  test("sends immediately when the cycle runs exactly at the send time", () => {
    const from = new Date("2026-07-25T01:00:00.000Z");
    assert.equal(nextSendTime("08:00", from).toISOString(), "2026-07-25T01:00:00.000Z");
  });

  test("crosses the month boundary", () => {
    // 2026-07-31 23:30 Bangkok = 16:30 UTC. Next 08:00 Bangkok is 1 Aug.
    const from = new Date("2026-07-31T16:30:00.000Z");
    assert.equal(nextSendTime("08:00", from).toISOString(), "2026-08-01T01:00:00.000Z");
  });

  test("handles a Bangkok-midnight send time, which is the previous UTC day", () => {
    // 2026-07-25 10:00 Bangkok. Next 00:00 Bangkok is 26 Jul, i.e. 17:00 UTC on 25 Jul.
    const from = new Date("2026-07-25T03:00:00.000Z");
    assert.equal(nextSendTime("00:00", from).toISOString(), "2026-07-25T17:00:00.000Z");
  });

  test("handles the last minute of the day", () => {
    const from = new Date("2026-07-25T03:00:00.000Z"); // 10:00 Bangkok
    assert.equal(nextSendTime("23:59", from).toISOString(), "2026-07-25T16:59:00.000Z");
  });

  test("ignores sub-second precision on the reference instant", () => {
    const from = new Date("2026-07-25T00:59:59.750Z");
    assert.equal(nextSendTime("08:00", from).toISOString(), "2026-07-25T01:00:00.000Z");
  });

  test("falls back to sending now when the stored time is malformed", () => {
    const from = new Date("2026-07-25T00:30:00.000Z");
    for (const bad of ["", "8:00", "24:00", "08:60", "abc", "08-00"]) {
      assert.equal(nextSendTime(bad, from).getTime(), from.getTime(), `expected passthrough for "${bad}"`);
    }
  });

  test("never returns an instant in the past for any valid time of day", () => {
    const from = new Date("2026-07-25T05:17:33.000Z");
    for (let hour = 0; hour < 24; hour++) {
      for (const minute of [0, 17, 59]) {
        const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
        const next = nextSendTime(time, from);
        assert.ok(next.getTime() >= from.getTime(), `${time} scheduled in the past`);
        // …and never more than 24h out, or a notice would skip a whole day.
        assert.ok(next.getTime() - from.getTime() <= 24 * 60 * 60 * 1000, `${time} scheduled too far out`);
      }
    }
  });
});
