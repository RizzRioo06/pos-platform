import assert from "node:assert/strict";
import test from "node:test";
import { signToken } from "../../src/utils/jwt";
import { prisma } from "../../src/config/prisma";
import { startTestServer } from "../helpers/httpTestServer";
import {
  assertSafeTestDatabase,
  clearSecurityFixtures,
  createSecurityUser,
} from "../helpers/testDatabase";

const jsonHeaders = { "Content-Type": "application/json" };
const hasSafeTestDatabase =
  process.env.NODE_ENV === "test" && /test/i.test(process.env.DATABASE_URL ?? "");
const databaseTest = hasSafeTestDatabase ? test : test.skip;

const postJson = (url: string, body: unknown, token?: string) =>
  fetch(url, {
    method: "POST",
    headers: token ? { ...jsonHeaders, Authorization: `Bearer ${token}` } : jsonHeaders,
    body: JSON.stringify(body),
  });

const putJson = (url: string, body: unknown, token?: string) =>
  fetch(url, {
    method: "PUT",
    headers: token ? { ...jsonHeaders, Authorization: `Bearer ${token}` } : jsonHeaders,
    body: JSON.stringify(body),
  });

const login = async (baseUrl: string, email: string) => {
  const response = await postJson(`${baseUrl}/api/v1/auth/login`, {
    email,
    password: "secret123",
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.user.password, undefined);
  assert.equal(body.data.user.failedLoginAttempts, undefined);
  assert.equal(typeof body.data.token, "string");
  return body.data.token as string;
};

databaseTest("auth responses are safe and admin routes reject missing, malformed, expired, and waiter tokens", async () => {
  assertSafeTestDatabase();
  await clearSecurityFixtures();
  const admin = await createSecurityUser("ADMIN", "admin-auth@security.test");
  const waiter = await createSecurityUser("WAITER", "waiter-auth@security.test");
  const server = await startTestServer();

  try {
    const adminToken = await login(server.baseUrl, admin.email);
    const waiterToken = await login(server.baseUrl, waiter.email);
    const expiredToken = signToken({ sub: admin.id, role: "ADMIN" }, "-1s");

    const missing = await fetch(`${server.baseUrl}/api/v1/menu/admin`);
    assert.equal(missing.status, 401);

    const malformed = await fetch(`${server.baseUrl}/api/v1/menu/admin`, {
      headers: { Authorization: "Bearer not-a-jwt" },
    });
    assert.equal(malformed.status, 401);

    const expired = await fetch(`${server.baseUrl}/api/v1/menu/admin`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert.equal(expired.status, 401);

    const waiterDenied = await fetch(`${server.baseUrl}/api/v1/menu/admin`, {
      headers: { Authorization: `Bearer ${waiterToken}` },
    });
    assert.equal(waiterDenied.status, 403);

    const adminAllowed = await fetch(`${server.baseUrl}/api/v1/menu/admin`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminAllowed.status, 200);
  } finally {
    await server.close();
    await clearSecurityFixtures();
  }
});

databaseTest("menu customization assignments are admin-only and can be cleared with empty arrays", async () => {
  assertSafeTestDatabase();
  await clearSecurityFixtures();
  const admin = await createSecurityUser("ADMIN", "admin-menu@security.test");
  const waiter = await createSecurityUser("WAITER", "waiter-menu@security.test");
  const category = await prisma.category.create({
    data: {
      nameEn: "Security Test Category",
      nameMy: "Security Test Category",
      nameTh: "Security Test Category",
      orderIndex: 999,
    },
  });
  const server = await startTestServer();

  try {
    const adminToken = await login(server.baseUrl, admin.email);
    const waiterToken = await login(server.baseUrl, waiter.email);

    const waiterCreate = await postJson(
      `${server.baseUrl}/api/v1/menu`,
      {
        categoryId: category.id,
        nameEn: "Security Test Forbidden Item",
        nameMy: "Security Test Forbidden Item",
        nameTh: "Security Test Forbidden Item",
        price: 10,
      },
      waiterToken,
    );
    assert.equal(waiterCreate.status, 403);

    const createdMenuResponse = await postJson(
      `${server.baseUrl}/api/v1/menu`,
      {
        categoryId: category.id,
        nameEn: "Security Test Menu Item",
        nameMy: "Security Test Menu Item",
        nameTh: "Security Test Menu Item",
        price: 25,
        allowModifiers: true,
        isActive: false,
      },
      adminToken,
    );
    const createdMenuBody = await createdMenuResponse.json();
    assert.equal(createdMenuResponse.status, 201);
    assert.equal(createdMenuBody.data.isActive, true);

    const publicDetails = await fetch(
      `${server.baseUrl}/api/v1/menu/${createdMenuBody.data.id}/details`,
    );
    assert.equal(publicDetails.status, 401);

    const groupResponse = await postJson(
      `${server.baseUrl}/api/v1/modifiers`,
      {
        nameEn: "Security Test Modifier Group",
        nameMy: "Security Test Modifier Group",
        nameTh: "Security Test Modifier Group",
      },
      adminToken,
    );
    const groupBody = await groupResponse.json();
    assert.equal(groupResponse.status, 201);

    const waiterAssign = await putJson(
      `${server.baseUrl}/api/v1/modifiers/menu/${createdMenuBody.data.id}`,
      { modifierGroupIds: [groupBody.data.id] },
      waiterToken,
    );
    assert.equal(waiterAssign.status, 403);

    const assign = await putJson(
      `${server.baseUrl}/api/v1/modifiers/menu/${createdMenuBody.data.id}`,
      { modifierGroupIds: [groupBody.data.id] },
      adminToken,
    );
    assert.equal(assign.status, 200);

    const clear = await putJson(
      `${server.baseUrl}/api/v1/modifiers/menu/${createdMenuBody.data.id}`,
      { modifierGroupIds: [] },
      adminToken,
    );
    assert.equal(clear.status, 200);

    const details = await fetch(`${server.baseUrl}/api/v1/menu/${createdMenuBody.data.id}/details`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const detailsBody = await details.json();
    assert.equal(details.status, 200);
    assert.deepEqual(detailsBody.data.assignedModifierGroups, []);
  } finally {
    await server.close();
    await clearSecurityFixtures();
  }
});
