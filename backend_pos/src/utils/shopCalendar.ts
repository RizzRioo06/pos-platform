import { z } from "zod";
import { env } from "../config/env";
import { ApiError } from "./errors";

const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: env.SHOP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function shopDateLabel(instant: Date) {
  const parts = calendar.formatToParts(instant);
  const part = (key: "year" | "month" | "day") => parts.find((p) => p.type === key)!.value;
  return [part("year").padStart(4, "0"), part("month"), part("day")].join("-");
}

const weekdays = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
] as const;

export function shopWeekday(instant = new Date()) {
  return weekdays[new Date(shopDateLabel(instant) + "T00:00:00Z").getUTCDay()]!;
}

const calendarDay = z.iso.date();
const timestamp = z.iso.datetime({ offset: true, local: true });

// Date inputs already name a business day. Only timestamps with an explicit
// offset represent instants. Never interpret a query in the server's timezone.
export function queryDateLabel(value: string | undefined, field: string) {
  if (!value) throw new ApiError(400, field + " is required");
  if (calendarDay.safeParse(value).success && !value.startsWith("0000-")) return value;
  if (timestamp.safeParse(value).success && !value.startsWith("0000-")) {
    if (!/(Z|[+-]\d\d:\d\d)$/.test(value)) return value.slice(0, 10);
    const instant = new Date(value);
    if (Number.isFinite(instant.getTime())) {
      const label = shopDateLabel(instant);
      if (calendarDay.safeParse(label).success) return label;
    }
  }
  throw new ApiError(400, field + " is invalid");
}

export function dateRange(start?: string, end?: string) {
  const startDateLabel = queryDateLabel(start, "start");
  const endDateLabel = queryDateLabel(end, "end");
  if (startDateLabel > endDateLabel)
    throw new ApiError(400, "start must be before or equal to end");
  return { startDateLabel, endDateLabel };
}

export function shiftDateLabel(label: string, days: number) {
  const day = new Date(label + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}
