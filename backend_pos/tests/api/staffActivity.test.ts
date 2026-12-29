import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { hashPassword } from "../../src/utils/password";
import { shopDateLabel } from "../../src/utils/shopCalendar";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

let server: TestServer;
const adminId = randomUUID();
const actorId = randomUUID();
const email = adminId + "@example.invalid";
const waiterEmail = actorId + "@example.invalid";
const admin = signToken({ sub: adminId, role: "ADMIN" });
const waiter = signToken({ sub: actorId, role: "WAITER" });
const password = "staff-fixture-" + randomUUID();
const activity = "/staff-activity";

before(async () => {
  assertSafeTestDatabase();
  await prisma.user.create({
    data: {
      id: adminId,
      email,
      role: "ADMIN",
      name: "Cedar admin",
      password: await hashPassword(password),
    },
  });
  server = await startTestServer();
});

after(async () => {
  assertSafeTestDatabase();
  const created = await prisma.user.findUnique({
    where: { email: waiterEmail },
    select: { id: true },
  });
  await prisma.auditEvent.deleteMany({
    where: { actorId: { in: [adminId, actorId, ...(created ? [created.id] : [])] } },
  });
  await prisma.user.deleteMany({ where: { OR: [{ id: adminId }, { email: waiterEmail }] } });
  await server?.close();
  await prisma.$disconnect();
});

async function call(path: string, token: string | null, method = "GET", body?: unknown) {
  const response = await fetch(server.baseUrl + "/api/v1" + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: response.status,
    cache: response.headers.get("cache-control"),
    body: (await response.json()) as any,
  };
}

test("staff directory and operational history are admin only with strict filters", async () => {
  assert.equal((await call(activity, null)).status, 401);
  assert.equal((await call(activity, waiter)).status, 403);
  for (const query of [
    "area=unknown",
    "start=2025-02-29",
    "start=2026-02-01&end=2026-01-31",
    "actorId=none",
    "cursor=1",
    "area=Order&area=User",
    "details=true",
  ])
    assert.equal((await call(activity + "?" + query, admin)).status, 400);
});

test("account writes record only the actor, target and operation after success", async () => {
  const account = { email: waiterEmail, name: "Cedar waiter", password, role: "ADMIN" };
  assert.equal((await call("/auth/waiters", waiter, "POST", account)).status, 403);
  const result = await call("/auth/waiters", admin, "POST", account);
  assert.equal(result.status, 201);
  const created = result.body.data;
  assert.equal(created.role, "WAITER");
  assert.equal((await call("/auth/waiters", admin, "POST", account)).status, 409);
  assert.equal(
    (await call("/auth/profile", admin, "PATCH", { email, password, name: "Cedar owner" })).status,
    200,
  );
  const token = signToken({ sub: created.id, role: "WAITER" });
  assert.equal(
    (
      await call("/auth/change-password", token, "PATCH", {
        oldPassword: "wrong-password",
        newPassword: password,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call("/auth/change-password", token, "PATCH", {
        oldPassword: password,
        newPassword: password + "2",
      })
    ).status,
    200,
  );
  const records = await prisma.auditEvent.findMany({
    where: { actorId: { in: [created.id, adminId] } },
  });
  assert.deepEqual(records.map((event) => event.action).sort(), [
    "PASSWORD_CHANGED",
    "PROFILE_UPDATED",
    "WAITER_CREATED",
  ]);
  for (const record of records) assert.deepEqual(record.details, {});
  const response = await call(activity + "?area=User&actorId=" + adminId, admin);
  assert.equal(response.status, 200);
  assert.ok(response.cache?.includes("no-store"));
  const data = response.body.data;
  assert.equal(data.events.length, 2);
  assert.equal(
    data.events.find((event: any) => event.action === "WAITER_CREATED").entityId,
    created.id,
  );
  assert.deepEqual(
    data.accounts.find((entry: any) => entry.id === created.id),
    {
      name: account.name,
      role: "WAITER",
      id: created.id,
    },
  );
  for (const secret of [email, waiterEmail, password, "failedLoginAttempts", "lockedUntil"]) {
    assert.ok(!JSON.stringify(data).includes(secret));
  }
});

test("shop-local date filters and stable cursor work for tied timestamps without exposing audit details", async () => {
  const createdAt = new Date("2024-06-01T23:55:00Z");
  const day = shopDateLabel(createdAt);
  const records = Array.from({ length: 33 }, () => ({
    id: randomUUID(),
    actorId,
    createdAt,
    entityType: "Order",
    action: "CREATED",
    entityId: randomUUID(),
    details: { customerNote: "DO NOT SHOW" },
  }));
  await prisma.auditEvent.createMany({
    data: [
      ...records,
      { ...records[0]!, id: randomUUID(), createdAt: new Date("2024-06-03T23:55:00Z") },
    ],
  });
  const path = activity + "?area=Order&actorId=" + actorId + "&start=" + day + "&end=" + day;
  const first = (await call(path, admin)).body.data;
  assert.equal(first.events.length, 30);
  assert.ok(!JSON.stringify(first).includes("DO NOT SHOW"));
  const second = (await call(path + "&cursor=" + first.nextCursor, admin)).body.data;
  assert.equal(second.nextCursor, null);
  const ids = [...first.events, ...second.events].map((entry) => entry.id);
  assert.deepEqual(
    ids,
    records
      .map((event) => event.id)
      .sort()
      .reverse(),
  );
});
