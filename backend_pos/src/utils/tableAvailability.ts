import { env } from "../config/env";
import type { OrderingSettings } from "../validators/settings.validator";

export type TableAvailabilityMode = "AUTO" | "MANUAL_OPEN" | "MANUAL_CLOSED";
type TableAvailabilityInput = { availabilityMode: TableAvailabilityMode };
type Schedule = Pick<OrderingSettings, "opensAt" | "closesAt">;

const shopClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: env.SHOP_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// Canonical HH:mm values compare chronologically. Opening is inclusive, closing exclusive.
export function isAutoScheduleOpen({ opensAt, closesAt }: Schedule, date = new Date()) {
  if (opensAt === "00:00" && closesAt === "00:00") return true;
  const now = shopClock.format(date);
  return opensAt < closesAt ? now >= opensAt && now < closesAt : now >= opensAt || now < closesAt;
}

export function isTableOpen(table: TableAvailabilityInput, schedule: Schedule, date = new Date()) {
  if (table.availabilityMode === "MANUAL_OPEN") return true;
  if (table.availabilityMode === "MANUAL_CLOSED") return false;
  return isAutoScheduleOpen(schedule, date);
}

export const withTableAvailability = <
  T extends TableAvailabilityInput & { isActive: boolean; deliveryLink?: boolean },
>(
  table: T,
  { opensAt, closesAt, tableOrdering }: Schedule & { tableOrdering?: boolean | undefined },
  date = new Date(),
) => ({
  ...table,
  isActive:
    (table.deliveryLink || tableOrdering !== false) &&
    isTableOpen(table, { opensAt, closesAt }, date),
  availabilitySource: table.availabilityMode === "AUTO" ? ("AUTO" as const) : ("MANUAL" as const),
  schedule: {
    opensAt,
    closesAt,
    timeZone: env.SHOP_TIME_ZONE,
    openHour: Number(opensAt.slice(0, 2)),
    closeHour: Number(closesAt.slice(0, 2)),
  },
});
