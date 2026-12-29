import assert from "node:assert/strict";
import test from "node:test";
import { isAutoScheduleOpen, isTableOpen } from "../../src/utils/tableAvailability";
import { env } from "../../src/config/env";

test("shop-local schedule includes opening, excludes closing, and handles overnight and all-day service", () => {
  assert.equal(env.SHOP_TIME_ZONE, "Asia/Bangkok");
  const at = (time: string) => new Date("2026-12-27T" + time + ":00+07:00");
  const day = { opensAt: "08:15", closesAt: "16:30" };
  const night = { opensAt: "22:45", closesAt: "02:15" };
  for (const [time, open] of [
    ["08:14", false],
    ["08:15", true],
    ["16:29", true],
    ["16:30", false],
  ] as const)
    assert.equal(isAutoScheduleOpen(day, at(time)), open);
  for (const [time, open] of [
    ["22:44", false],
    ["22:45", true],
    ["00:00", true],
    ["02:15", false],
  ] as const)
    assert.equal(isAutoScheduleOpen(night, at(time)), open);
  assert.equal(isAutoScheduleOpen({ opensAt: "00:00", closesAt: "00:00" }, at("00:00")), true);
  assert.equal(isTableOpen({ availabilityMode: "MANUAL_OPEN" }, day, at("21:00")), true);
  assert.equal(isTableOpen({ availabilityMode: "MANUAL_CLOSED" }, day, at("12:00")), false);
});
