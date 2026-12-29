import { SETTLEMENT_CURRENCY } from "../config/shopDefaults";
import { Prisma, type PrintJobStatus } from "@prisma/client";
import { z } from "zod";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { demoPrintPayload } from "../demo/presentation";
import { ApiError } from "../utils/errors";
import { shopDateLabel } from "../utils/shopCalendar";
import { orderInclude } from "./order.service";
import { canRefundManually, minorUnits } from "./splitLedger";
import { lockShopOrders } from "./orderLock";
import { getReceiptProfile } from "./settings.service";

export const splitPrefix = "receipt-split:";
export const refundPrefix = "receipt-refund:";
export const receiptRequest = z.strictObject({
  documentId: z.union([z.literal("payment"), z.string().uuid()]),
  previousJobId: z.string().uuid().nullable(),
  paperSize: z.enum(["58mm", "80mm"]),
  receiptLanguage: z.enum(["EN", "MM"]),
  confirmed: z.literal(true),
});

type ReceiptJob = {
  id: string;
  status: PrintJobStatus;
  createdAt: Date;
  completedAt: Date | null;
  attemptCount: number;
  printerId: string;
  documentId: string;
  isReprint: boolean;
  errorCode: string | null;
  requesterId: string | null;
  closedBy: string | null;
  expiredClaim: boolean;
};
type Document = {
  id: string;
  kind: "payment" | "retail" | "stripe" | "share" | "manual";
  method?: string;
  received?: number;
  refundable?: number;
  orderNumber: string;
  amount: number;
  recordedAt: Date;
  reversed?: boolean;
};
// Reconstruct the entire settlement even when the screen is showing a filtered subset.
// Legacy orders without payment IDs are safe to print only individually.
async function loadReceipt(
  tx: Prisma.TransactionClient,
  order: {
    id: string;
    paymentId: string | null;
    splitBillId: string | null;
    paymentMethod: string | null;
    paidAt: Date | null;
  },
) {
  const group = await tx.order.findMany({
    where: order.splitBillId
      ? { splitBillId: order.splitBillId }
      : order.paymentId
        ? { paymentId: order.paymentId }
        : { id: order.id },
    include: orderInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const openSplit = !!order.splitBillId && !order.paymentId;
  if (openSplit && group.some((o) => o.status !== "OPEN" || o.paymentStatus !== "UNPAID"))
    throw new ApiError(409, "Refresh the split bill.");
  if (
    !openSplit &&
    (!group.length ||
      !order.paymentMethod ||
      group.some(
        (entry) =>
          entry.paymentStatus !== "PAID" ||
          entry.status === "CANCELLED" ||
          entry.paymentMethod !== order.paymentMethod,
      ))
  )
    throw new ApiError(409, "This receipt cannot be verified. Refresh the order.");
  const orders = group.map((entry) => ({
    ...entry,
    items: entry.items
      .filter((item) => item.status === "ACTIVE")
      .map((item) => ({
        ...item,
        menuItem: item.menuItem && {
          ...item.menuItem,
          nameEn: item.soldNameEn ?? item.menuItem.nameEn,
          nameMy: item.soldNameMy ?? item.menuItem.nameMy,
          nameTh: item.soldNameTh ?? item.menuItem.nameTh,
        },
      })),
  }));
  const tenders = order.splitBillId
    ? await tx.splitTender.findMany({
        where: { billId: order.splitBillId, voidedAt: null },
        include: { refunds: true },
        orderBy: { position: "asc" },
      })
    : [];
  if (
    order.splitBillId &&
    !openSplit &&
    tenders.reduce((sum, t) => sum + minorUnits(t.amount), 0) !==
      orders.reduce((sum, o) => sum + minorUnits(o.grandTotal), 0)
  )
    throw new ApiError(409, "Cannot verify the split total.");
  return {
    openSplit,
    tenders,
    orders,
    paymentId: order.paymentId,
    paidAt: order.paidAt,
    paymentMethod: order.splitBillId ? "SPLIT" : order.paymentMethod,
    receivedAmount:
      order.paymentMethod === "CASH"
        ? group
            .reduce(
              (sum, entry) => sum.plus(entry.receivedAmount ?? entry.grandTotal),
              new Prisma.Decimal(0),
            )
            .toNumber()
        : undefined,
  };
}

async function review(tx: Prisma.TransactionClient, orderId: string, admin: boolean) {
  const anchor = await tx.order.findUnique({ where: { id: orderId } });
  if (!anchor) throw new ApiError(404, "Order not found");
  const sale = await loadReceipt(tx, anchor);
  const ids = sale.orders.map((o) => o.id);
  const documents: Document[] = sale.openSplit
    ? []
    : [
        {
          id: "payment",
          kind: "payment",
          orderNumber: sale.orders.map((o) => o.orderNumber).join(", "),
          recordedAt: anchor.paidAt ?? anchor.createdAt,
          amount: sale.orders
            .reduce((total, o) => total.plus(o.grandTotal), new Prisma.Decimal(0))
            .times(100)
            .toNumber(),
        },
      ];
  const groupLabel = sale.orders.map((o) => o.orderNumber).join(", ");
  const allowRefund = admin && !sale.openSplit && canRefundManually(sale.orders);
  for (const t of sale.tenders) {
    const amount = minorUnits(t.amount);
    documents.push({
      id: t.id,
      kind: "share",
      method: t.method,
      orderNumber: groupLabel,
      amount,
      received: minorUnits(t.received),
      recordedAt: t.createdAt,
      ...(allowRefund && !t.stripePaymentId
        ? { refundable: amount - t.refunds.reduce((sum, r) => sum + minorUnits(r.amount), 0) }
        : {}),
    });
    if (admin)
      for (const r of t.refunds)
        documents.push({
          id: r.id,
          kind: "manual",
          method: t.method,
          orderNumber: groupLabel,
          amount: minorUnits(r.amount),
          recordedAt: r.createdAt,
        });
  }
  if (admin) {
    for (const order of sale.orders) {
      for (const line of order.items) {
        for (const row of line.returns) {
          if (row.refund.gt(0) && !row.replacementSku)
            documents.push({
              id: row.id,
              kind: "retail",
              orderNumber: order.orderNumber,
              amount: row.refund.times(100).toNumber(),
              recordedAt: row.createdAt,
            });
        }
      }
    }
    const refunds = await tx.stripeRefund.findMany({
      where: {
        payment: { orderId: { in: ids }, paidAt: { not: null } },
        status: { in: ["succeeded", "failed", "canceled"] },
      },
      select: {
        id: true,
        amount: true,
        status: true,
        createdAt: true,
        succeededAt: true,
        payment: { select: { method: true, order: { select: { orderNumber: true } } } },
      },
      orderBy: { succeededAt: "desc" },
    });
    for (const r of refunds)
      documents.push({
        id: r.id,
        kind: "stripe",
        ...(r.payment.method ? { method: r.payment.method } : {}),
        orderNumber: r.payment.order.orderNumber,
        amount: r.amount,
        recordedAt: r.succeededAt ?? r.createdAt,
        reversed: r.status !== "succeeded" || !r.succeededAt,
      });
  }
  // Do not return print payloads, hardware diagnostics or customer information.
  const jobs = await tx.$queryRaw<ReceiptJob[]>`
    SELECT id, status, "createdAt", "completedAt", "attemptCount", "printerId",
      COALESCE(payload->>'receiptDocument','payment') AS "documentId",
      COALESCE(payload->>'isReprint'='true',false) AS "isReprint",
      "errorCode", payload->>'requesterId' AS "requesterId", payload->>'closedBy' AS "closedBy",
      (${admin} AND status IN ('DISPATCHED','RECEIVED','PRINTING')
       AND "leaseExpiresAt" IS NOT NULL AND "leaseExpiresAt" <= NOW()) AS "expiredClaim"
    FROM "PrintJob"
    WHERE "printType"='RECEIPT' AND "orderId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY "createdAt" DESC, id DESC`;
  const summaries = documents.map((doc) => {
    const history = jobs.filter((job) => job.documentId === doc.id);
    const active = history.find((job) => !["FAILED", "CANCELLED", "PRINTED"].includes(job.status));
    return {
      ...doc,
      history,
      activeJobId: active?.id ?? null,
      canClose: active?.expiredClaim ?? false,
    };
  });
  return { sale, summaries: summaries.filter((d) => !d.reversed || d.history.length) };
}

export async function receiptHistory(orderId: string, admin: boolean) {
  return prisma.$transaction(
    async (tx) => {
      const { sale, summaries } = await review(tx, orderId, admin);
      return { method: sale.paymentMethod, documents: summaries };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

type ReceiptInput =
  | z.infer<typeof receiptRequest>
  | {
      documentId: "payment";
      paperSize: string;
      receiptLanguage: string;
      legacy: { reprint: boolean; key: string | undefined; priority: number };
    };

export async function enqueueReceipt(
  orderId: string,
  actorId: string | undefined,
  input: ReceiptInput,
  admin = false,
) {
  const profile = await getReceiptProfile();
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const { sale, summaries } = await review(tx, orderId, admin);
    const doc = summaries.find((d) => d.id === input.documentId);
    if (!admin && input.documentId !== "payment" && doc?.kind !== "share")
      throw new ApiError(403, "Admin access required");
    if (!doc || doc.reversed)
      throw new ApiError(409, "This refund is unavailable. Refresh receipts.");
    const last = doc.history[0];
    const legacy = "legacy" in input ? input.legacy : null;
    const group = sale.paymentId ? "payment:" + sale.paymentId : "legacy:" + orderId;
    const previous = "previousJobId" in input ? input.previousJobId : (last?.id ?? null);
    // The previous job is a one-use version for this document. Two terminals
    // seeing the same history can only create one successor, even after a timeout.
    const rawKey =
      doc.kind !== "payment"
        ? (doc.kind === "share" ? "share:" : refundPrefix) + doc.id + ":" + (previous ?? "first")
        : (legacy?.key ??
          (!previous || (legacy && !legacy.reprint)
            ? "receipt:" + group + ":v2"
            : "receipt-copy:" + group + ":" + previous));
    const key = sale.tenders.length ? splitPrefix + rawKey : rawKey;
    const prior = await tx.printJob.findUnique({ where: { idempotencyKey: key } });
    if (prior) {
      if (!doc.history.some((job) => job.id === prior.id))
        throw new ApiError(409, "Receipt reference belongs to another bill.");
      return prior;
    }
    if (previous !== (last?.id ?? null) || doc.activeJobId)
      throw new ApiError(
        409,
        "Receipt history changed or printing is in progress. Refresh before printing.",
      );
    const isReprint = Boolean(last || legacy?.reprint);
    const { tenders, openSplit, ...combined } = sale;
    if (openSplit && doc.kind !== "share") throw new ApiError(409, "This bill is still open.");
    const parts = tenders.map((t) => ({
      method: t.method,
      amount: minorUnits(t.amount),
      received: minorUnits(t.received),
      online: !!t.stripePaymentId,
    }));
    const payload = {
      shopName: profile.name,
      receiptProfile: profile,
      receiptDocument: doc.id,
      paperSize: input.paperSize,
      receiptLanguage: input.receiptLanguage,
      requesterId: actorId,
      isReprint,
      ...(doc.kind === "payment"
        ? {
            ...combined,
            ...(parts.length
              ? {
                  splitTenders: parts,
                  receivedAmount: parts.reduce((sum, t) => sum + t.received, 0) / 100,
                }
              : {}),
          }
        : doc.kind === "share"
          ? {
              paymentMethod: doc.method,
              shareReceipt: {
                ...parts[tenders.findIndex((t) => t.id === doc.id)],
                reference: doc.id,
                orderNumber: doc.orderNumber,
                date: shopDateLabel(doc.recordedAt),
                currency: SETTLEMENT_CURRENCY.toUpperCase(),
              },
            }
          : {
              paymentMethod: doc.method ?? sale.paymentMethod,
              refundReceipt: {
                source: doc.kind,
                currency: SETTLEMENT_CURRENCY.toUpperCase(),
                orderNumber: doc.orderNumber,
                reference: doc.id,
                amount: doc.amount,
                date: shopDateLabel(doc.recordedAt),
              },
            }),
    };
    return tx.printJob.create({
      data: {
        orderId,
        printerId: env.KITCHEN_PRINTER_ID,
        branchId: env.PRINT_BRANCH_ID,
        printType: "RECEIPT",
        status: "QUEUED",
        priority: legacy?.priority ?? 0,
        maxAttempts: env.PRINT_JOB_MAX_ATTEMPTS,
        idempotencyKey: key,
        payload: JSON.parse(JSON.stringify(demoPrintPayload(payload))),
      },
    });
  });
}

// An expired lease says nothing about paper delivery. Closing it must be a
// separate, deliberate action and must not start a replacement print.
export async function closeStalledReceipt(orderId: string, jobId: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const { summaries } = await review(tx, orderId, true);
    if (!summaries.some((doc) => doc.activeJobId === jobId && doc.canClose))
      throw new ApiError(409, "This job is no longer stalled. Refresh receipt history.");
    const changed = await tx.$executeRaw`
      UPDATE "PrintJob"
      SET status='CANCELLED', "updatedAt"=NOW(), "errorCode"='DELIVERY_UNCERTAIN',
          payload=jsonb_set(payload,'{closedBy}',to_jsonb(${actorId}::text))
      WHERE id=${jobId}::uuid AND "printType"='RECEIPT'
        AND status IN ('DISPATCHED','RECEIVED','PRINTING') AND "leaseExpiresAt" <= NOW()`;
    if (!changed) throw new ApiError(409, "Printer status changed. Refresh receipt history.");
    return { id: jobId, status: "CANCELLED" };
  });
}
