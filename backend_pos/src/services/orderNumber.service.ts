import { Prisma } from "@prisma/client";
import { shopDateLabel } from "../utils/shopCalendar";

// Allocate and insert in one transaction. Use the same instant for the prefix
// and createdAt, even if a lock wait spans midnight. Old server-local prefixes
// stay reserved regardless of the time zone used when the orders were written.
export async function generateOrderNumber(tx: Prisma.TransactionClient, createdAt: Date) {
  const datePart = shopDateLabel(createdAt).replace(/-/g, "");
  const prefix = `ORD-${datePart}-`;
  const lockKey = `order-number:v1:${datePart}`;
  await tx.$queryRaw(
    Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
  );

  // Numeric suffixes can have gaps or more than three digits. Ignore custom
  // references. Use numeric in SQL and text on the wire to avoid rounding.
  const [row] = await tx.$queryRaw<{ next: string }[]>`
    SELECT (COALESCE(MAX(substring("orderNumber" from '-([0-9]+)$')::numeric), 0) + 1)::text AS next
    FROM "Order"
    WHERE "orderNumber" LIKE ${prefix + "%"}
      AND "orderNumber" ~ ${"^" + prefix + "[0-9]+$"}
  `;
  if (!row) throw new Error("Unable to allocate an order number");
  return prefix + row.next.padStart(3, "0");
}
