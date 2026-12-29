import { enqueueReceipt, refundPrefix, splitPrefix } from "./receipt.service";
import { lockShopOrders } from "./orderLock";
import { randomUUID } from "crypto";
import { Prisma, PrintJobStatus, PrintJobType } from "@prisma/client";
import { prisma } from "../config/prisma";
import { createScreenTicket, kitchenMode } from "./kitchen.service";
import { env } from "../config/env";
import { emitStaffEvent } from "../socket";
import { ApiError } from "../utils/errors";
import { getReceiptProfile } from "./settings.service";
import { demoPrintPayload } from "../demo/presentation";
import {
  INCOMPLETE_PRINT_JOB_STATUSES,
  isValidPrintJobTransition,
  resolveFailedPrintJobStatus,
} from "./printJobState";

const isRetryable = (status: PrintJobStatus) => status === "FAILED" || status === "RETRYING";

const serializeOrderPayload = (order: any) => JSON.parse(JSON.stringify(demoPrintPayload(order)));
const PRINT_JOB_LEASE_SECONDS = 120;

const getKitchenIdempotencyKey = (orderId: string, printerId: string) =>
  `order:${orderId}:printer:${printerId}:type:KITCHEN:version:1`;

const getDefaultPrinterId = () => env.KITCHEN_PRINTER_ID;

const getDefaultBranchId = () => env.PRINT_BRANCH_ID;

const getGeneratedIdempotencyKey = (printType: PrintJobType, orderId: string, printerId: string) =>
  `print:${printType}:order:${orderId}:printer:${printerId}:request:${randomUUID()}`;

const emitPrintJob = (event: string, payload: unknown) => {
  try {
    emitStaffEvent(event, payload);
  } catch {
    // Socket delivery is best-effort; the database remains the source of truth.
  }
};

export const createKitchenPrintJobForOrder = async (order: any) => {
  if (order?.automaticKitchen === false) return null;
  if (!order?.id) {
    throw new ApiError(400, "Order is required for print job creation");
  }

  const printerId = env.KITCHEN_PRINTER_ID;
  const branchId = env.PRINT_BRANCH_ID;
  const idempotencyKey = getKitchenIdempotencyKey(order.id, printerId);

  const job = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    if ((await kitchenMode(tx)) === "SCREEN") {
      await createScreenTicket(tx, order, idempotencyKey);
      return null;
    }
    return tx.printJob.upsert({
      where: { idempotencyKey },
      update: {},
      create: {
        orderId: order.id,
        printerId,
        branchId,
        printType: "KITCHEN",
        status: "QUEUED",
        priority: 0,
        maxAttempts: env.PRINT_JOB_MAX_ATTEMPTS,
        idempotencyKey,
        queuedAt: new Date(),
        payload: serializeOrderPayload(order) as Prisma.InputJsonValue,
      },
    });
  });
  if (!job) return null;

  console.info(
    JSON.stringify({
      event: "print_job_created",
      printJobId: job.id,
      orderId: job.orderId,
      printerId: job.printerId,
      status: job.status,
    }),
  );

  emitPrintJob("print-job-created", {
    printJobId: job.id,
    printerId: job.printerId,
    branchId: job.branchId,
    printType: job.printType,
    status: job.status,
  });

  return job;
};

export function notifyReceipt(job: {
  id: string;
  printerId: string;
  branchId: string;
  status: PrintJobStatus;
}) {
  if (job.status === "QUEUED")
    emitPrintJob("print-job-created", {
      printJobId: job.id,
      printerId: job.printerId,
      branchId: job.branchId,
      printType: "RECEIPT",
      status: job.status,
    });
}

export const createQueuedPrintJob = async ({
  orderId,
  printType,
  payload,
  priority = 0,
  actorId,
  idempotencyKey,
}: {
  orderId: string;
  printType: PrintJobType;
  payload: unknown;
  priority?: number | undefined;
  actorId?: string | undefined;
  idempotencyKey?: string | undefined;
}) => {
  if (printType === "KITCHEN" || printType === "REPRINT") {
    throw new ApiError(
      409,
      "Refresh the Orders page and confirm a kitchen reprint with its item review and reason.",
      [],
      {
        code: "REPRINT_CONFIRMATION_REQUIRED",
      },
    );
  }
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw new ApiError(404, "Order not found");

  const printerId = getDefaultPrinterId();
  const branchId = getDefaultBranchId();
  const key = idempotencyKey?.trim() || getGeneratedIdempotencyKey(printType, orderId, printerId);
  const supplied = payload as Record<string, unknown>;
  const isReceipt = printType === "RECEIPT";
  if (isReceipt && (supplied.isReprint || supplied.paymentId) && order.paymentStatus !== "PAID")
    throw new ApiError(409, "A receipt reprint requires a paid order.");
  if (isReceipt && supplied.paymentId && supplied.paymentId !== order.paymentId)
    throw new ApiError(409, "The selected payment changed. Refresh the order.");
  if (
    key.startsWith(refundPrefix) ||
    key.startsWith(splitPrefix) ||
    "shareReceipt" in supplied ||
    "splitTenders" in supplied ||
    key.startsWith("receipt-copy:") ||
    "refundReceipt" in supplied ||
    "receiptDocument" in supplied
  )
    throw new ApiError(400, "Use the verified receipt action.");
  if (
    key.startsWith("receipt:") &&
    (!isReceipt ||
      order.paymentStatus !== "PAID" ||
      key !==
        "receipt:" +
          (order.paymentId ? "payment:" + order.paymentId : "legacy:" + order.id) +
          ":v2")
  )
    throw new ApiError(409, "Receipt key does not match this payment.");
  if (isReceipt && order.paymentStatus === "PAID") {
    const receipt = await enqueueReceipt(orderId, actorId, {
      paperSize: supplied.paperSize === "58mm" ? "58mm" : "80mm",
      receiptLanguage: supplied.receiptLanguage === "MM" ? "MM" : "EN",
      documentId: "payment",
      legacy: { reprint: supplied.isReprint === true, key: idempotencyKey, priority },
    });
    notifyReceipt(receipt);
    return receipt;
  }
  const profile = await getReceiptProfile();
  const printPayload = {
    ...supplied,
    ...(isReceipt && { requesterId: actorId, receiptDocument: "unpaid" }),
    shopName: profile.name,
    receiptProfile: profile,
  };

  const job = await prisma.printJob.upsert({
    where: { idempotencyKey: key },
    update: {},
    create: {
      orderId,
      printerId,
      branchId,
      printType,
      payload: serializeOrderPayload(printPayload) as Prisma.InputJsonValue,
      status: "QUEUED",
      priority,
      queuedAt: new Date(),
      maxAttempts: env.PRINT_JOB_MAX_ATTEMPTS,
      idempotencyKey: key,
    },
  });

  emitPrintJob("print-job-created", {
    printJobId: job.id,
    printerId: job.printerId,
    branchId: job.branchId,
    printType: job.printType,
    status: job.status,
  });

  return job;
};

export const listAvailablePrintJobs = async (params: {
  printerId?: string | undefined;
  branchId?: string | undefined;
  androidDeviceId?: string | undefined;
  refundReceipts?: boolean | undefined;
  splitReceipts?: boolean | undefined;
  limit?: number | undefined;
}) => {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const screen = (await kitchenMode(tx)) === "SCREEN";
    const now = new Date();
    const limit = Math.min(Math.max(params.limit ?? env.PRINT_JOB_BATCH_SIZE, 1), 50);
    const printerId = params.printerId?.trim() || env.KITCHEN_PRINTER_ID;
    const branchId = params.branchId?.trim() || env.PRINT_BRANCH_ID;
    const androidDeviceId = params.androidDeviceId?.trim() || null;

    // Legacy polling must respect claims made by the Android queue. An expired
    // lease only makes queued work transferable, never a ticket already sent.
    const owned: Prisma.PrintJobWhereInput = androidDeviceId
      ? { OR: [{ claimedBy: androidDeviceId }, { claimedBy: null, androidDeviceId }] }
      : { claimedBy: null, androidDeviceId: null };
    const dispatchable: Prisma.PrintJobWhereInput = {
      status: { in: ["QUEUED", "RETRYING"] },
      OR: [{ claimedBy: null, androidDeviceId: null }, { leaseExpiresAt: { lte: now } }],
    };

    const jobs = await tx.printJob.findMany({
      where: {
        printerId,
        branchId,
        NOT: [
          ...(!params.refundReceipts ? [{ idempotencyKey: { startsWith: refundPrefix } }] : []),
          ...(!params.splitReceipts ? [{ idempotencyKey: { startsWith: splitPrefix } }] : []),
        ],
        ...(screen
          ? {
              OR: [
                { printType: { not: "KITCHEN" as const } },
                { payload: { path: ["isReprint"], equals: true } },
              ],
            }
          : {}),
        status: { in: ["QUEUED", "RETRYING", "DISPATCHED", "RECEIVED"] },
        AND: [{ OR: [owned, dispatchable] }],
        attemptCount: { lt: env.PRINT_JOB_MAX_ATTEMPTS + 1 },
      },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take: limit,
    });

    const dispatchableIds = jobs
      .filter((job) => job.status === "QUEUED" || job.status === "RETRYING")
      .map((job) => job.id);

    if (dispatchableIds.length > 0) {
      await tx.printJob.updateMany({
        where: {
          id: { in: dispatchableIds },
          status: { in: ["QUEUED", "RETRYING"] },
          OR: [owned, dispatchable],
        },
        data: {
          status: "DISPATCHED",
          dispatchedAt: now,
          androidDeviceId,
          claimedBy: androidDeviceId,
          claimedAt: now,
          leaseExpiresAt: new Date(now.getTime() + PRINT_JOB_LEASE_SECONDS * 1000),
        },
      });
    }

    const refreshed = await tx.printJob.findMany({
      where: {
        id: { in: jobs.map((job) => job.id) },
        status: { in: ["DISPATCHED", "RECEIVED"] },
        ...owned,
      },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
    });

    return refreshed;
  });
};

export const claimPrintJobs = async (params: {
  printerId?: string | undefined;
  branchId?: string | undefined;
  androidDeviceId: string;
  refundReceipts?: boolean | undefined;
  splitReceipts?: boolean | undefined;
  limit?: number | undefined;
}) => {
  const limit = Math.min(Math.max(params.limit ?? 1, 1), 10);
  const printerId = params.printerId?.trim() || env.KITCHEN_PRINTER_ID;
  const branchId = params.branchId?.trim() || env.PRINT_BRANCH_ID;
  const androidDeviceId = params.androidDeviceId.trim();

  const jobs = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const screen = (await kitchenMode(tx)) === "SCREEN";
    return tx.$queryRaw<any[]>`
      WITH candidate AS (
        SELECT id
        FROM "PrintJob"
        WHERE "printerId" = ${printerId}
          AND "branchId" = ${branchId}
          AND (${params.splitReceipts === true} OR "idempotencyKey" NOT LIKE ${splitPrefix + "%"})
          AND (${params.refundReceipts === true} OR "idempotencyKey" NOT LIKE ${refundPrefix + "%"})
          AND (NOT ${screen} OR "printType" <> 'KITCHEN'::"PrintJobType" OR payload->>'isReprint' = 'true')
          AND status IN ('PENDING'::"PrintJobStatus", 'QUEUED'::"PrintJobStatus", 'RETRYING'::"PrintJobStatus")
          AND "attemptCount" < "maxAttempts" + 1
          AND (
            "claimedBy" IS NULL
            OR "leaseExpiresAt" IS NULL
            OR "leaseExpiresAt" <= NOW()
          )
        ORDER BY priority DESC, "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
      )
      UPDATE "PrintJob" AS pj
      SET
        status = 'DISPATCHED'::"PrintJobStatus",
        "dispatchedAt" = NOW(),
        "androidDeviceId" = ${androidDeviceId},
        "claimedBy" = ${androidDeviceId},
        "claimedAt" = NOW(),
        "leaseExpiresAt" = NOW() + (${PRINT_JOB_LEASE_SECONDS} * INTERVAL '1 second'),
        "updatedAt" = NOW()
      FROM candidate
      WHERE pj.id = candidate.id
      RETURNING pj.*
    `;
  });

  return jobs;
};

export const getIncompletePrintJobs = async (params: {
  printerId?: string | undefined;
  branchId?: string | undefined;
  androidDeviceId?: string | undefined;
  refundReceipts?: boolean | undefined;
  splitReceipts?: boolean | undefined;
}) => {
  const printerId = params.printerId?.trim() || env.KITCHEN_PRINTER_ID;
  const branchId = params.branchId?.trim() || env.PRINT_BRANCH_ID;

  const screen = (await kitchenMode(prisma)) === "SCREEN";
  return prisma.printJob.findMany({
    where: {
      printerId,
      branchId,
      NOT: [
        ...(!params.refundReceipts ? [{ idempotencyKey: { startsWith: refundPrefix } }] : []),
        ...(!params.splitReceipts ? [{ idempotencyKey: { startsWith: splitPrefix } }] : []),
      ],
      AND: screen
        ? [
            {
              OR: [
                { printType: { not: "KITCHEN" } },
                { payload: { path: ["isReprint"], equals: true } },
              ],
            },
          ]
        : [],
      status: { in: INCOMPLETE_PRINT_JOB_STATUSES },
      ...(params.androidDeviceId
        ? { OR: [{ androidDeviceId: null }, { androidDeviceId: params.androidDeviceId }] }
        : {}),
    },
    orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
  });
};

export const acknowledgePrintJob = async (
  id: string,
  payload: {
    printerId: string;
    androidDeviceId: string;
    status: PrintJobStatus;
    attemptNumber?: number | undefined;
    retryable?: boolean | undefined;
    errorCode?: string | null | undefined;
    errorMessage?: string | null | undefined;
    timestamp?: string | null | undefined;
  },
) => {
  const job = await prisma.printJob.findUnique({ where: { id } });
  if (!job) {
    throw new ApiError(404, "Print job not found");
  }

  if (job.printerId !== payload.printerId) {
    throw new ApiError(409, "Print job is assigned to a different printer");
  }

  const nextStatus = payload.status;
  if (job.printType === "RECEIPT" && job.status === "CANCELLED" && nextStatus !== "CANCELLED")
    throw new ApiError(410, "This receipt has been closed. Do not print it.");

  if (
    job.printType === "RECEIPT" &&
    !["RECEIVED", "PRINTING", "PRINTED", "FAILED"].includes(nextStatus)
  )
    throw new ApiError(409, "Use receipt history to recover a print job.");
  if (job.status === "PRINTED" && nextStatus === "PRINTED") {
    return job;
  }

  const protectedAckStatuses = new Set<PrintJobStatus>([
    "RECEIVED",
    "PRINTING",
    "PRINTED",
    "FAILED",
  ]);
  if (protectedAckStatuses.has(nextStatus)) {
    if (job.claimedBy && job.claimedBy !== payload.androidDeviceId) {
      throw new ApiError(409, "Print job is claimed by a different Android device");
    }
    if (!job.claimedBy && job.androidDeviceId && job.androidDeviceId !== payload.androidDeviceId) {
      throw new ApiError(409, "Print job is assigned to a different Android device");
    }
  }

  if (job.status === "PRINTING" && (nextStatus === "RECEIVED" || nextStatus === "PRINTING")) {
    return job;
  }
  if (job.status === "RECEIVED" && nextStatus === "RECEIVED") {
    return job;
  }
  if (job.status === "DISPATCHED" && nextStatus === "PRINTING") {
    // Older or recovering clients can skip the explicit RECEIVED ack.
  } else if (job.status === "DISPATCHED" && nextStatus === "PRINTED") {
    // Older clients can complete a job after missing intermediate acks.
  } else if (job.status === "RECEIVED" && nextStatus === "PRINTED") {
    // Accept completion if the client missed or retried the PRINTING ack.
  } else if (job.status === "RETRYING" && nextStatus === "PRINTING") {
    // Accept retry workers that start printing immediately after fetching.
  } else if (job.status === "QUEUED" && nextStatus === "PRINTING") {
    // Accept clients that begin work before the refreshed DISPATCHED state reaches them.
  } else if (job.status === "QUEUED" && nextStatus === "PRINTED") {
    // Accept completion from clients that processed a just-created job very quickly.
  } else if (job.status === "RETRYING" && nextStatus === "PRINTED") {
    // Accept completion from retry clients that skipped intermediate acks.
  } else if (!isValidPrintJobTransition(job.status, nextStatus)) {
    if (job.status === nextStatus) {
      return job;
    }
    throw new ApiError(409, `Invalid print job transition ${job.status} -> ${nextStatus}`);
  }

  const requestedAttempt = payload.attemptNumber ?? job.attemptCount;
  if (requestedAttempt < job.attemptCount && nextStatus !== "PRINTED" && nextStatus !== "FAILED") {
    throw new ApiError(409, "Stale print job acknowledgement");
  }

  const now = payload.timestamp ? new Date(payload.timestamp) : new Date();
  const data: Prisma.PrintJobUpdateManyMutationInput = {
    status: nextStatus,
    androidDeviceId: payload.androidDeviceId,
    claimedBy: payload.androidDeviceId,
    leaseExpiresAt: new Date(Date.now() + PRINT_JOB_LEASE_SECONDS * 1000),
    errorCode: payload.errorCode ?? null,
    lastError: payload.errorMessage ?? null,
  };

  if (nextStatus === "RECEIVED") data.receivedAt = now;
  if (nextStatus === "PRINTING") {
    data.startedAt = now;
    data.attemptCount = { increment: 1 };
  }
  if (nextStatus === "PRINTED") {
    data.completedAt = now;
    data.failedAt = null;
    data.lastError = null;
    data.errorCode = null;
  }
  if (nextStatus === "FAILED") {
    data.failedAt = now;
    // A renderer or start-ack failure can consume an Android attempt before
    // the server sees PRINTING. Do not leave the receipt retrying forever.
    const attempts =
      job.printType === "RECEIPT"
        ? Math.max(job.attemptCount, Math.min(requestedAttempt, job.maxAttempts))
        : job.attemptCount;
    data.attemptCount = attempts;
    data.status = resolveFailedPrintJobStatus(attempts, job.maxAttempts, payload.retryable);
  }

  // A late device notification must never overwrite completion or a refund reversal.
  const result = await prisma.printJob.updateMany({
    where: { id, status: job.status, claimedBy: job.claimedBy, attemptCount: job.attemptCount },
    data,
  });
  const updated = await prisma.printJob.findUniqueOrThrow({ where: { id } });
  if (!result.count && updated.status !== nextStatus)
    throw new ApiError(409, "Print job changed. Check the latest status.");

  console.info(
    JSON.stringify({
      event: "print_job_acknowledged",
      printJobId: updated.id,
      printerId: updated.printerId,
      androidDeviceId: updated.androidDeviceId,
      previousStatus: job.status,
      status: updated.status,
      attemptCount: updated.attemptCount,
      retryable: payload.retryable !== false && isRetryable(updated.status),
      errorCode: updated.errorCode,
    }),
  );

  emitPrintJob("print-job-updated", {
    printJobId: updated.id,
    printerId: updated.printerId,
    branchId: updated.branchId,
    status: updated.status,
  });

  return updated;
};

export const createReprintJob = async (orderId: string, payload: any) => {
  const created = await createQueuedPrintJob({
    orderId,
    printType: PrintJobType.REPRINT,
    payload,
  });

  return created;
};
