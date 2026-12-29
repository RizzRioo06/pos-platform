import { createHash, createHmac, randomUUID } from "crypto";
import jwt from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import { emitStaffEvent } from "../socket";
import { orderInclude } from "./order.service";
import type { KitchenReprintInput } from "../validators/printJob.validator";

const fail = (message: string, code = "REPRINT_SOURCE_CHANGED"): never => {
  throw new ApiError(409, message, [], { code });
};
const canonical = (value: any): any => {
  if (value instanceof Date) return value.toISOString();
  if (value?.toJSON) return canonical(value.toJSON());
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  }
  return value;
};
const hash = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
const keyFor = (intentId: string) => `kitchen-reprint:v1:${intentId}`;
const lockIntent = async (tx: Prisma.TransactionClient, key: string) => {
  // Lock intent before source orders/FKs in every creation/closure path. This
  // also prevents a late create from racing a closed-intent tombstone.
  await tx.$queryRaw(
    Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
  );
};
// Domain-separated key: a signed review must never be accepted as a login JWT.
const previewSigningKey = createHmac("sha256", env.JWT_SECRET)
  .update("kitchen-reprint-preview-v1")
  .digest("base64");
const businessDate = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: env.SHOP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

// No order is discovered by table number here: membership is always explicit.
export const buildKitchenReprintSnapshot = async (db: any, orderIds: string[]) => {
  const ids = [...orderIds].sort();
  const orders: any[] = await db.order.findMany({
    where: { id: { in: ids } },
    include: orderInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (orders.length !== ids.length || new Set(ids).size !== ids.length)
    fail("One or more source orders are unavailable.");
  const primary = orders[orders.length - 1];
  if (!primary) fail("Select at least one order.");
  const seen = new Set<string>();
  for (const order of orders) {
    if (order.automaticKitchen === false) fail("This order was created without a kitchen ticket.");
    if (order.status === "CANCELLED")
      fail("A selected order was cancelled. Review the items again.");
    if (order.orderType !== primary.orderType)
      fail("Different order modes cannot share a kitchen reprint.");
    if (order.paymentStatus !== primary.paymentStatus)
      fail("Paid and unpaid orders cannot share a kitchen reprint.");
    if (orders.length > 1) {
      if (businessDate(order.createdAt) !== businessDate(primary.createdAt))
        fail("Orders from different days must be reprinted separately.");
      if (
        primary.orderType === "DINE_IN" &&
        (!primary.tableId || order.tableId !== primary.tableId)
      )
        fail("Different tables cannot share a kitchen reprint.");
      if (
        primary.orderType === "DELIVERY" &&
        (!primary.deliverySessionId || order.deliverySessionId !== primary.deliverySessionId)
      )
        fail("Different delivery sessions cannot share a kitchen reprint.");
      if (primary.orderType === "TAKEAWAY") fail("Takeaway orders must be reprinted separately.");
      if (
        primary.paymentStatus === "PAID" &&
        (!primary.paymentId || order.paymentId !== primary.paymentId)
      )
        fail("Separately settled orders must be reprinted separately.");
    }
    order.items = order.items
      .filter((item: any) => {
        if (!item.id || item.orderId !== order.id || seen.has(item.id))
          fail("Item provenance could not be verified.");
        seen.add(item.id);
        return (
          item.sendToKitchen !== false &&
          item.status !== "CANCELLED" &&
          Boolean(item.menuItemId || item.manualPrintToKitchen)
        );
      })
      .sort((a: any, b: any) => a.id.localeCompare(b.id));
    for (const item of order.items) {
      item.addOns?.sort((a: any, b: any) => a.id.localeCompare(b.id));
      item.modifiers?.sort((a: any, b: any) => a.id.localeCompare(b.id));
    }
    if (!order.items.length) fail("A selected order has no active kitchen items.");
  }
  // A table already settled between the selected orders is a known seating boundary.
  if (orders.length > 1 && primary.orderType === "DINE_IN" && primary.paymentStatus !== "PAID") {
    const boundary = await db.order.findFirst({
      where: {
        tableId: primary.tableId,
        paymentStatus: "PAID",
        paidAt: { gt: orders[0].createdAt, lte: primary.createdAt },
      },
      select: { id: true },
    });
    if (boundary)
      fail("This table was settled between the selected orders. Reprint each seating separately.");
  }
  const snapshot = JSON.parse(JSON.stringify(orders));
  return { orders: snapshot, sourceOrderIds: ids, snapshotHash: hash(snapshot) };
};

export const previewKitchenReprint = async (orderIds: string[], requesterId: string) => {
  const snapshot = await buildKitchenReprintSnapshot(prisma, orderIds);
  const expiresAt = new Date(Date.now() + 10 * 60000).toISOString();
  const previewToken = jwt.sign(
    {
      purpose: "kitchen-reprint-preview-v1",
      requesterId,
      orderIds: snapshot.sourceOrderIds,
      snapshotHash: snapshot.snapshotHash,
    },
    previewSigningKey,
    { expiresIn: "10m", audience: "kitchen-reprint", algorithm: "HS256" },
  );
  return { orders: snapshot.orders, previewToken, expiresAt };
};

const readPreview = (
  token: string,
  requesterId: string,
  ignoreExpiration = false,
): { orderIds: string[]; snapshotHash: string } => {
  let decoded: any;
  try {
    decoded = jwt.verify(token, previewSigningKey, {
      audience: "kitchen-reprint",
      algorithms: ["HS256"],
      ignoreExpiration,
    });
  } catch {
    return fail(
      "The item review expired. Check request status, then refresh the review.",
      "REPRINT_PREVIEW_EXPIRED",
    );
  }
  if (
    decoded?.purpose !== "kitchen-reprint-preview-v1" ||
    decoded.requesterId !== requesterId ||
    !Array.isArray(decoded.orderIds) ||
    !decoded.orderIds.length ||
    decoded.orderIds.length > 30 ||
    typeof decoded.snapshotHash !== "string"
  )
    fail("Invalid kitchen reprint review.");
  return decoded;
};

export const getKitchenReprintIntent = async (intentId: string, requesterId: string) => {
  const job = await prisma.printJob.findUnique({ where: { idempotencyKey: keyFor(intentId) } });
  if (job && (job.payload as any)?.kitchenReprintAudit?.requesterId !== requesterId)
    throw new ApiError(403, "This reprint belongs to another requester.");
  return job;
};

export const createKitchenReprint = async (input: KitchenReprintInput, requesterId: string) => {
  // Device is recorded for each attempt, but is not an intent discriminator:
  // two terminals retrying the same authenticated intent must return one job.
  const { deviceId: _deviceId, ...intent } = input;
  const requestHash = hash({ ...intent, requesterId });
  const key = keyFor(input.intentId);
  const newJobId = randomUUID();
  const assertSameIntent = (job: any) => {
    if (job.payload?.kitchenReprintAudit?.requestHash !== requestHash)
      fail(
        "This intent already exists with a different review, reason, or requester. Check request status.",
        "REPRINT_INTENT_CONFLICT",
      );
    return job;
  };
  const job = await prisma.$transaction(async (tx) => {
    await lockIntent(tx, key);
    const existing = await tx.printJob.findUnique({ where: { idempotencyKey: key } });
    // Replays resolve before expiry/current-order validation, even after payment.
    if (existing) return assertSameIntent(existing);
    const preview = readPreview(input.previewToken, requesterId);
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM "Order" WHERE id IN (${Prisma.join(preview.orderIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`,
    );
    const snapshot = await buildKitchenReprintSnapshot(tx, preview.orderIds);
    if (snapshot.snapshotHash !== preview.snapshotHash)
      fail("The order or its items changed. Refresh the item review before printing.");
    if (snapshot.orders.length > 1 && !input.sameSeatingConfirmed)
      fail(
        "Confirm that every selected order belongs to the same seating or delivery session.",
        "REPRINT_SEATING_CONFIRMATION_REQUIRED",
      );
    const primary = snapshot.orders[snapshot.orders.length - 1];
    const audit = {
      version: 1,
      intentId: input.intentId,
      requestHash,
      requesterId,
      deviceId: input.deviceId,
      reason: input.reason,
      sourceOrderIds: snapshot.sourceOrderIds,
      tableId: primary.tableId,
      tableNumber: primary.tableNumber,
      sameSeatingConfirmed: input.sameSeatingConfirmed,
      snapshotHash: snapshot.snapshotHash,
      requestedAt: new Date().toISOString(),
    };
    const created = await tx.printJob.upsert({
      where: { idempotencyKey: key },
      update: {},
      create: {
        id: newJobId,
        orderId: primary.id,
        printerId: env.KITCHEN_PRINTER_ID,
        branchId: env.PRINT_BRANCH_ID,
        printType: "KITCHEN",
        status: "QUEUED",
        maxAttempts: env.PRINT_JOB_MAX_ATTEMPTS,
        idempotencyKey: key,
        queuedAt: new Date(),
        payload: {
          ...primary,
          ...(env.DEMO_MODE ? { demoMode: true } : {}),
          items: snapshot.orders.flatMap((order: any) => order.items),
          sourceOrderIds: snapshot.sourceOrderIds,
          isReprint: true,
          paperSize: input.paperSize,
          kitchenLanguage: input.kitchenLanguage,
          kitchenReprintAudit: audit,
        } as Prisma.InputJsonValue,
      },
    });
    return assertSameIntent(created);
  });
  console.info(
    JSON.stringify({
      event: job.id === newJobId ? "kitchen_reprint_created" : "kitchen_reprint_intent_reused",
      printJobId: job.id,
      ...(job.payload as any).kitchenReprintAudit,
      requestHash: undefined,
      attemptDeviceId: input.deviceId,
    }),
  );
  if (job.id === newJobId) {
    try {
      emitStaffEvent("print-job-created", {
        printJobId: job.id,
        printerId: job.printerId,
        branchId: job.branchId,
        printType: job.printType,
        status: job.status,
      });
    } catch {
      /* durable polling remains available */
    }
  }
  return job;
};

// Close only an intent that has not yet been accepted. A CANCELLED tombstone
// wins the same unique key against a late POST; existing queued/printed jobs
// are returned unchanged. This is never a queue-clearing operation.
export const closeUnacceptedKitchenReprint = async (
  input: KitchenReprintInput,
  requesterId: string,
) => {
  const { deviceId: _deviceId, ...intent } = input;
  const requestHash = hash({ ...intent, requesterId });
  const key = keyFor(input.intentId);
  const assertOwner = (job: any) => {
    if (job.payload?.kitchenReprintAudit?.requesterId !== requesterId)
      throw new ApiError(403, "This reprint belongs to another requester.");
    return job;
  };
  const job = await prisma.$transaction(async (tx) => {
    await lockIntent(tx, key);
    const existing = await tx.printJob.findUnique({ where: { idempotencyKey: key } });
    if (existing) return assertOwner(existing);
    const preview = readPreview(input.previewToken, requesterId, true);
    const primary = await tx.order.findFirst({
      where: { id: { in: preview.orderIds } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (!primary)
      return fail("The source order is unavailable. A manager must resolve this intent.");
    const closed = await tx.printJob.upsert({
      where: { idempotencyKey: key },
      update: {},
      create: {
        orderId: primary.id,
        printerId: env.KITCHEN_PRINTER_ID,
        branchId: env.PRINT_BRANCH_ID,
        printType: "KITCHEN",
        status: "CANCELLED",
        idempotencyKey: key,
        payload: {
          id: primary.id,
          items: [],
          isReprint: true,
          kitchenReprintAudit: {
            version: 1,
            intentId: input.intentId,
            requestHash,
            requesterId,
            deviceId: input.deviceId,
            reason: input.reason,
            sourceOrderIds: preview.orderIds,
            tableId: primary.tableId,
            tableNumber: primary.tableNumber,
            requestedAt: new Date().toISOString(),
            disposition: "UNACCEPTED_INTENT_CLOSED",
          },
        },
      },
    });
    return assertOwner(closed);
  });
  console.info(
    JSON.stringify({
      event: "kitchen_reprint_intent_resolved_without_new_print",
      printJobId: job.id,
      ...(job.payload as any).kitchenReprintAudit,
      requestHash: undefined,
      status: job.status,
      attemptDeviceId: input.deviceId,
    }),
  );
  return job;
};
