import { PrintJobStatus } from "@prisma/client";

export const INCOMPLETE_PRINT_JOB_STATUSES: PrintJobStatus[] = [
  "PENDING",
  "QUEUED",
  "DISPATCHED",
  "RECEIVED",
  "PRINTING",
  "FAILED",
  "RETRYING",
];

export const PRINT_JOB_TRANSITIONS: Record<PrintJobStatus, PrintJobStatus[]> = {
  PENDING: ["QUEUED", "DISPATCHED", "CANCELLED"],
  QUEUED: ["DISPATCHED", "CANCELLED"],
  DISPATCHED: ["RECEIVED", "FAILED", "CANCELLED"],
  RECEIVED: ["PRINTING", "FAILED", "CANCELLED"],
  PRINTING: ["PRINTED", "FAILED"],
  PRINTED: [],
  FAILED: ["RETRYING", "CANCELLED"],
  RETRYING: ["DISPATCHED", "FAILED", "CANCELLED"],
  CANCELLED: [],
};

export const isValidPrintJobTransition = (
  currentStatus: PrintJobStatus,
  nextStatus: PrintJobStatus,
) => PRINT_JOB_TRANSITIONS[currentStatus].includes(nextStatus);

export const isIncompletePrintJobStatus = (status: PrintJobStatus) =>
  INCOMPLETE_PRINT_JOB_STATUSES.includes(status);

export const shouldRetryPrintJob = (attemptCount: number, maxAttempts: number) =>
  attemptCount < maxAttempts;

export const resolveFailedPrintJobStatus = (
  attemptCount: number,
  maxAttempts: number,
  retryable = true,
): PrintJobStatus =>
  retryable && shouldRetryPrintJob(attemptCount, maxAttempts) ? "RETRYING" : "FAILED";
