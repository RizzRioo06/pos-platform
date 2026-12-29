import { Prisma } from "@prisma/client";
import { env } from "../config/env";

// Sales queries alias Order as o. Older paid imports may have no payment time.
export const paidSale = Prisma.sql`o."paymentStatus" = 'PAID' AND o."status" <> 'CANCELLED'`;
export const localSaleTime = Prisma.sql`((COALESCE(o."paidAt", o."createdAt") AT TIME ZONE 'UTC') AT TIME ZONE ${env.SHOP_TIME_ZONE})`;
export const localSaleDay = Prisma.sql`(${localSaleTime})::date`;
export const localRefundDay = Prisma.sql`(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${env.SHOP_TIME_ZONE})::date`;

// Keep original tender in gross sales. Only settled refunds reduce net on their completion day.
export const nonItemRefunds = Prisma.sql`
  SELECT r."createdAt", r.amount AS refund FROM "SplitRefund" r JOIN "SplitTender" t ON t.id=r."tenderId" WHERE t."voidedAt" IS NULL
  UNION ALL
  SELECT "succeededAt", amount::numeric / 100 FROM "StripeRefund" WHERE status = 'succeeded'`;
export const refundLedger = Prisma.sql`(
  SELECT "createdAt", refund FROM "RetailReturn"
  UNION ALL
  ${nonItemRefunds}
) AS refunds`;

// Count a split once, even if several orders belong to the bill. Each
// tender points at exactly one order. Gross revenue remains order-based.
export const tenderTotals = Prisma.sql`
  LEFT JOIN LATERAL (
    SELECT SUM(t.amount) FILTER (WHERE t.method='CASH') AS cash,
      SUM(t.amount) FILTER (WHERE t.method IN ('CARD','PROMPTPAY')) AS bank
    FROM "SplitTender" t WHERE t."orderId"=o.id AND t."billId"=o."splitBillId" AND t."voidedAt" IS NULL
  ) split ON o."splitBillId" IS NOT NULL`;
export const saleCash = Prisma.sql`COALESCE(SUM(CASE WHEN o."paymentMethod"='CASH' THEN o."grandTotal" ELSE split.cash END),0)::float8`;
export const saleBank = Prisma.sql`COALESCE(SUM(CASE WHEN o."paymentMethod" IN ('PROMPTPAY','CARD') THEN o."grandTotal" ELSE split.bank END),0)::float8`;

// Correlate each source independently to avoid multiplying refunds by item
// count. Shared tender refunds belong to the bill, not its anchor order.
export const orderRefunds = Prisma.sql`
  CROSS JOIN LATERAL (
    SELECT COALESCE((
      SELECT SUM(r.refund) FROM "RetailReturn" r
      JOIN "OrderItem" i ON i.id=r."orderItemId" WHERE i."orderId"=o.id
    ),0) + COALESCE((
      SELECT SUM(r.amount)::numeric/100 FROM "StripeRefund" r
      JOIN "StripePayment" s ON s.id=r."paymentId"
      WHERE s."orderId"=o.id AND r.status='succeeded'
    ),0) AS individual,
    COALESCE((
      SELECT SUM(r.amount) FROM "SplitRefund" r
      JOIN "SplitTender" t ON t.id=r."tenderId"
      WHERE t."billId"=o."splitBillId" AND t."voidedAt" IS NULL
    ),0) AS split,
    COUNT(*) > 1 AS shared, SUM(b."grandTotal") AS bill
    FROM "Order" b WHERE b."splitBillId"=o."splitBillId"
  ) refunds`;
