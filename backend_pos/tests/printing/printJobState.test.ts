import assert from "node:assert/strict";
import test from "node:test";
import { printJobAckSchema } from "../../src/validators/printJob.validator";
import {
  isIncompletePrintJobStatus,
  isValidPrintJobTransition,
  resolveFailedPrintJobStatus,
  shouldRetryPrintJob,
} from "../../src/services/printJobState";

type SimulatedJob = {
  id: string;
  priority: number;
  createdAt: number;
  attempts: number;
  maxAttempts: number;
  status: "QUEUED" | "PRINTING" | "PRINTED" | "FAILED" | "RETRYING";
};

class FakePrinterAdapter {
  public active = 0;
  public maxActive = 0;
  public printed: string[] = [];
  private failuresBeforeSuccess: number;
  private delayMs: number;

  constructor(options: { failuresBeforeSuccess?: number; delayMs?: number } = {}) {
    this.failuresBeforeSuccess = options.failuresBeforeSuccess ?? 0;
    this.delayMs = options.delayMs ?? 0;
  }

  async print(job: SimulatedJob) {
    this.active += 1;
    this.maxActive = Math.max(this.maxActive, this.active);
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    this.active -= 1;

    if (this.failuresBeforeSuccess > 0) {
      this.failuresBeforeSuccess -= 1;
      throw new Error("simulated printer failure");
    }

    this.printed.push(job.id);
  }
}

class SimulatedPrintQueue {
  private jobs = new Map<string, SimulatedJob>();
  private processing = Promise.resolve();

  enqueue(job: SimulatedJob) {
    if (this.jobs.has(job.id)) return false;
    this.jobs.set(job.id, job);
    return true;
  }

  async drain(printer: FakePrinterAdapter) {
    this.processing = this.processing.then(async () => {
      while (true) {
        const next = [...this.jobs.values()]
          .filter((job) => job.status === "QUEUED" || job.status === "RETRYING")
          .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt)[0];
        if (!next) return;

        next.status = "PRINTING";
        next.attempts += 1;
        try {
          await printer.print(next);
          next.status = "PRINTED";
        } catch {
          next.status = resolveFailedPrintJobStatus(next.attempts, next.maxAttempts) as
            | "FAILED"
            | "RETRYING";
        }
      }
    });
    return this.processing;
  }
}

test("print job state machine rejects invalid transitions", () => {
  assert.equal(isValidPrintJobTransition("QUEUED", "PRINTED"), false);
  assert.equal(isValidPrintJobTransition("QUEUED", "DISPATCHED"), true);
  assert.equal(isValidPrintJobTransition("PRINTING", "PRINTED"), true);
  assert.equal(isValidPrintJobTransition("PRINTED", "FAILED"), false);
});

test("retry policy respects max attempts", () => {
  assert.equal(shouldRetryPrintJob(1, 3), true);
  assert.equal(shouldRetryPrintJob(3, 3), false);
  assert.equal(resolveFailedPrintJobStatus(1, 3), "RETRYING");
  assert.equal(resolveFailedPrintJobStatus(3, 3), "FAILED");
});

test("uncertain delivery stops automatic retries and keeps the public printer error", () => {
  const ack = printJobAckSchema.parse({
    printerId: "kitchen",
    androidDeviceId: "android-test",
    status: "FAILED",
    errorCode: "PRINTER_ERROR",
    retryable: false,
  });
  assert.equal(ack.errorCode, "PRINTER_ERROR");
  assert.equal(resolveFailedPrintJobStatus(1, 3, ack.retryable), "FAILED");
  assert.equal(resolveFailedPrintJobStatus(1, 3, true), "RETRYING");
  assert.equal(resolveFailedPrintJobStatus(1, 3, undefined), "RETRYING");
});

test("incomplete status helper excludes terminal states", () => {
  assert.equal(isIncompletePrintJobStatus("QUEUED"), true);
  assert.equal(isIncompletePrintJobStatus("RETRYING"), true);
  assert.equal(isIncompletePrintJobStatus("PRINTED"), false);
  assert.equal(isIncompletePrintJobStatus("CANCELLED"), false);
});

test("queue rejects duplicate jobs and preserves priority ordering", async () => {
  const queue = new SimulatedPrintQueue();
  assert.equal(queue.enqueue({ id: "low", priority: 0, createdAt: 1, attempts: 0, maxAttempts: 3, status: "QUEUED" }), true);
  assert.equal(queue.enqueue({ id: "high", priority: 10, createdAt: 2, attempts: 0, maxAttempts: 3, status: "QUEUED" }), true);
  assert.equal(queue.enqueue({ id: "high", priority: 10, createdAt: 2, attempts: 0, maxAttempts: 3, status: "QUEUED" }), false);

  const printer = new FakePrinterAdapter();
  await queue.drain(printer);
  assert.deepEqual(printer.printed, ["high", "low"]);
});

test("queue retries failures and stops at retry limit", async () => {
  const retryQueue = new SimulatedPrintQueue();
  retryQueue.enqueue({ id: "retry-ok", priority: 0, createdAt: 1, attempts: 0, maxAttempts: 3, status: "QUEUED" });
  const retryPrinter = new FakePrinterAdapter({ failuresBeforeSuccess: 1 });
  await retryQueue.drain(retryPrinter);
  assert.deepEqual(retryPrinter.printed, ["retry-ok"]);

  const failedQueue = new SimulatedPrintQueue();
  failedQueue.enqueue({ id: "retry-fail", priority: 0, createdAt: 1, attempts: 0, maxAttempts: 2, status: "QUEUED" });
  const failedPrinter = new FakePrinterAdapter({ failuresBeforeSuccess: 5 });
  await failedQueue.drain(failedPrinter);
  assert.deepEqual(failedPrinter.printed, []);
});

test("concurrent drain calls still use one printer access at a time", async () => {
  const queue = new SimulatedPrintQueue();
  for (let index = 0; index < 50; index += 1) {
    queue.enqueue({
      id: `job-${index}`,
      priority: index % 3,
      createdAt: index,
      attempts: 0,
      maxAttempts: 3,
      status: "QUEUED",
    });
  }

  const printer = new FakePrinterAdapter({ delayMs: 1 });
  await Promise.all(Array.from({ length: 10 }, () => queue.drain(printer)));
  assert.equal(printer.printed.length, 50);
  assert.equal(printer.maxActive, 1);
});
