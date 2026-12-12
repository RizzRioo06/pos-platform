/**
 * Order Number Service
 *
 * Generates human-readable order numbers in the format: ORD-YYYYMMDD-XXX
 * Where XXX is the daily sequence number (resets daily).
 *
 * Allocation and insertion must use the same transaction. A daily advisory
 * lock serializes allocation across backend processes until insertion commits.
 */

import { Prisma } from "@prisma/client";

// ============================================================================
// Constants
// ============================================================================

const ORDER_PREFIX = "ORD";
const MIN_SEQUENCE_DIGITS = 3;

// ============================================================================
// Internal Helper Functions
// ============================================================================

/**
 * Returns the start and end of today in local server time.
 *
 * Returns:
 * - start: today at 00:00:00.000
 * - end: tomorrow at 00:00:00.000
 *
 * Uses local timezone (not UTC).
 */
function getTodayRange(): { start: Date; end: Date } {
  const today = new Date();

  // Start of today: 00:00:00.000
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0, 0);

  // End of today / start of tomorrow: 00:00:00.000
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  return { start, end };
}

/**
 * Converts a date into YYYYMMDD format.
 *
 * Example:
 * - May 14, 2026 → "20260514"
 */
function formatDatePart(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}${month}${day}`;
}

/**
 * Pads a sequence number to at least 3 digits using leading zeros.
 *
 * Rules:
 * - Numbers < 100 are left-padded with zeros
 * - Numbers >= 1000 are not padded
 *
 * Examples:
 * - 1 → "001"
 * - 12 → "012"
 * - 123 → "123"
 * - 1234 → "1234"
 */
function formatSequence(sequence: number): string {
  return String(sequence).padStart(MIN_SEQUENCE_DIGITS, "0");
}

// ============================================================================
// Exported Function
// ============================================================================

/**
 * Generates a human-readable order number.
 *
 * Format: ORD-YYYYMMDD-XXX
 *
 * Where:
 * - ORD = fixed prefix
 * - YYYYMMDD = today's local date
 * - XXX = daily sequence number (padded to at least 3 digits)
 *
 * The sequence is derived from counting orders created today.
 * The sequence resets every day at 00:00:00.000 local time.
 *
 * The caller must insert the order in this same transaction. The existing
 * count-based sequence, local server date, and visible format are preserved.
 * Unique-constraint retries remain necessary during a mixed-version rollout.
 *
 * @returns A promise that resolves to the formatted order number.
 * @throws Any database error is allowed to propagate.
 *
 * Examples:
 * - Today = 2026-05-14, orders today = 0 → "ORD-20260514-001"
 * - Today = 2026-05-14, orders today = 99 → "ORD-20260514-100"
 * - Today = 2026-05-14, orders today = 1233 → "ORD-20260514-1234"
 */
export async function generateOrderNumber(tx: Prisma.TransactionClient): Promise<string> {
  // 1. Get today's date range in local time
  const { start, end } = getTodayRange();
  const datePart = formatDatePart(start);
  const lockKey = `order-number:v1:${datePart}`;
  await tx.$queryRaw(
    Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
  );

  // 2. Count how many orders were created today
  const todayCount = await tx.order.count({
    where: {
      createdAt: {
        gte: start,
        lt: end,
      },
    },
  });

  // 3. Calculate next sequence number
  const nextSequence = todayCount + 1;

  // 5. Format sequence part (padded to at least 3 digits)
  const sequencePart = formatSequence(nextSequence);

  // 6. Return formatted order number
  return `${ORDER_PREFIX}-${datePart}-${sequencePart}`;
}
