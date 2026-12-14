import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, mock } from "node:test";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

// HTTP regression for the October 20 tablet error. No database or printer is
// needed: the legacy route must reject before consulting either one.
let server: TestServer;
const originalRead = prisma.order.findUnique;
const originalWrite = prisma.printJob.upsert;
const reads = mock.fn(async () => {
  assert.fail("A rejected legacy kitchen request must not read an order");
});
const writes = mock.fn(async () => {
  assert.fail("A rejected legacy kitchen request must not create a print job");
});
before(async () => {
  prisma.order.findUnique = reads as any;
  prisma.printJob.upsert = writes as any;
  server = await startTestServer();
});
after(async () => {
  await server?.close();
  prisma.order.findUnique = originalRead;
  prisma.printJob.upsert = originalWrite;
  await prisma.$disconnect();
});
const send = async (body: unknown, path = "", authenticated = true) => {
  const response = await fetch(`${server.baseUrl}/api/v1/print-jobs${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authenticated
        ? { Authorization: `Bearer ${signToken({ sub: randomUUID(), role: "WAITER" })}` }
        : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() } as any;
};
const legacy = (paymentStatus: string, printType = "KITCHEN") => ({
  orderId: randomUUID(),
  printType,
  payload: {
    // Synthetic illustration of the screenshot labels, never a real order UUID.
    orderNumber: "SYNTHETIC-ORD-20261020-049",
    tableNumber: "Table 2",
    paymentStatus,
    isReprint: true,
    items: [{ id: randomUUID(), manualName: "Simulated tea", quantity: 1 }],
    paperSize: "80mm",
    kitchenLanguage: "EN",
  },
});

test("legacy tablet KITCHEN and REPRINT bodies return the exact 409 before any database access", async () => {
  for (const payment of ["UNPAID", "PAID"]) {
    for (const type of ["KITCHEN", "REPRINT"]) {
      const result = await send(legacy(payment, type));
      assert.deepEqual(result, {
        status: 409,
        body: {
          success: false,
          message:
            "Refresh the Orders page and confirm a kitchen reprint with its item review and reason.",
          errors: [],
          code: "REPRINT_CONFIRMATION_REQUIRED",
        },
      });
    }
  }
  assert.equal(reads.mock.callCount(), 0);
  assert.equal(writes.mock.callCount(), 0);
});

test("repeated legacy requests and adding a key or confirmation cannot bypass the review route", async () => {
  const body = {
    ...legacy("UNPAID"),
    idempotencyKey: `synthetic-reprint:${randomUUID()}`,
    confirmed: true,
    reason: "Paper was damaged",
  };
  const results = await Promise.all(Array.from({ length: 4 }, () => send(body)));
  assert(results.every((result) => result.status === 409));
  assert(results.every((result) => result.body.code === "REPRINT_CONFIRMATION_REQUIRED"));
  assert.equal(reads.mock.callCount(), 0);
  assert.equal(writes.mock.callCount(), 0);
});

test("authentication and schema failures are distinguishable from the legacy compatibility guard", async () => {
  assert.equal((await send(legacy("UNPAID"), "", false)).status, 401);
  const malformed = await send({ printType: "KITCHEN", payload: {} });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.message, "Validation error");
  const wrongRoute = await send(legacy("UNPAID"), "/kitchen-reprints");
  assert.equal(wrongRoute.status, 400);
  assert.equal(wrongRoute.body.message, "Validation error");
  assert.equal(reads.mock.callCount(), 0);
  assert.equal(writes.mock.callCount(), 0);
});
