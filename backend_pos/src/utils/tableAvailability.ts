import { env } from "../config/env";

export const TABLE_AUTO_OPEN_HOUR = 5;
export const TABLE_AUTO_CLOSE_HOUR = 21;

export type TableAvailabilityMode = "AUTO" | "MANUAL_OPEN" | "MANUAL_CLOSED";

type TableAvailabilityInput = {
  availabilityMode: TableAvailabilityMode;
};

const getHourInShopTimeZone = (date: Date): number => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: env.SHOP_TIME_ZONE,
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return Number.isFinite(hour) ? hour : date.getHours();
};

export const isAutoScheduleOpen = (date = new Date()): boolean => {
  const hour = getHourInShopTimeZone(date);
  return hour >= TABLE_AUTO_OPEN_HOUR && hour < TABLE_AUTO_CLOSE_HOUR;
};

export const isTableOpen = (table: TableAvailabilityInput, date = new Date()): boolean => {
  if (table.availabilityMode === "MANUAL_OPEN") return true;
  if (table.availabilityMode === "MANUAL_CLOSED") return false;
  return isAutoScheduleOpen(date);
};

export const withTableAvailability = <
  T extends TableAvailabilityInput & { isActive: boolean },
>(
  table: T,
  date = new Date(),
) => ({
  ...table,
  isActive: isTableOpen(table, date),
  availabilitySource: table.availabilityMode === "AUTO" ? ("AUTO" as const) : ("MANUAL" as const),
  schedule: {
    openHour: TABLE_AUTO_OPEN_HOUR,
    closeHour: TABLE_AUTO_CLOSE_HOUR,
    timeZone: env.SHOP_TIME_ZONE,
  },
});
