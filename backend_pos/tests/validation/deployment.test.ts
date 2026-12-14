import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { readDatabaseUrl, readDeployment } from "../../src/config/deployment";
import { resolveBaseUrl } from "../../src/controllers/qr.controller";
import { env } from "../../src/config/env";
import { resolvePublicPath } from "../../src/utils/file";
import { getDashboardCacheKey } from "../../src/services/dashboardCache.service";
import {
  getCustomerMenuCacheKey,
  getCustomerMenuCachePattern,
} from "../../src/services/customerMenuCache.service";
import type { Request } from "express";

const local = {
  NODE_ENV: "development",
  DEPLOYMENT_ID: "shop-local",
  JWT_SECRET: "a".repeat(64),
  DATABASE_URL: "postgresql://local:unused@127.0.0.1:55432/pos_local",
  PUBLIC_BASE_URL: "http://127.0.0.1:5173",
  CORS_ORIGIN: "http://127.0.0.1:5173",
};

test("backend configuration normalizes deployment URLs and resolves a private upload root", () => {
  const c = readDeployment(
    { ...local, PUBLIC_BASE_URL: local.PUBLIC_BASE_URL + "/", UPLOAD_DIR: "data/uploads" },
    "/tmp/product",
  );
  assert.equal(c.QR_BASE_URL, local.PUBLIC_BASE_URL);
  assert.equal(c.HOST, "127.0.0.1");
  assert.equal(c.UPLOAD_DIR, "/tmp/product/data/uploads");
  assert.equal(c.PRINT_BRANCH_ID, "shop-local");
});

test("backend rejects missing secrets, wildcard CORS, mismatched QR URLs and invalid numbers", () => {
  for (const override of [
    { JWT_SECRET: "" },
    { DEPLOYMENT_ID: "" },
    { CORS_ORIGIN: "*" },
    { PUBLIC_BASE_URL: "" },
    { QR_BASE_URL: "http://127.0.0.1:9999" },
    { PORT: "NaN" },
    { PORT: "0" },
    { BCRYPT_SALT_ROUNDS: "0" },
    { SHOP_TIME_ZONE: "invalid/zone" },
    { TRUST_PROXY: "true" },
    { JWT_EXPIRES_IN: "0d" },
    { REDIS_URL: "redis://remote.example.test" },
  ])
    assert.throws(() => readDeployment({ ...local, ...override }), /Invalid configuration/);
});

test("production requires HTTPS while local mode rejects remote and deceptive hosts", () => {
  assert.throws(() => readDeployment({ ...local, NODE_ENV: "production" }), /HTTPS/);
  for (const url of [
    "http://127.attacker.test",
    "https://shop.example.test",
    "https://shop.example.invalid",
    "http://127.0.0.1/path",
    "http://127.0.0.1/?a=1",
  ]) {
    assert.throws(
      () => readDeployment({ ...local, PUBLIC_BASE_URL: url }),
      /Invalid configuration/,
    );
  }
  assert.doesNotThrow(() =>
    readDeployment({
      ...local,
      NODE_ENV: "production",
      PUBLIC_BASE_URL: "https://shop.example.test",
      CORS_ORIGIN: "https://shop.example.test",
    }),
  );
});

test("database validation uses the actual database name and never discloses supplied credentials", () => {
  assert.throws(
    () => readDatabaseUrl("postgresql://test:unused@127.0.0.1/production?hint=test", "test"),
    /test database/,
  );
  assert.throws(
    () => readDatabaseUrl("postgresql://test:unused@remote.example.test/product_test", "test"),
    /local database/,
  );
  assert.doesNotThrow(() =>
    readDatabaseUrl("postgresql://test:unused@127.0.0.1/product_test", "test"),
  );
  const sensitive = "never-print-this-value";
  try {
    readDeployment({ ...local, PUBLIC_BASE_URL: `https://user:${sensitive}@shop.example.test` });
    assert.fail();
  } catch (e) {
    assert.ok(e instanceof Error && !e.message.includes(sensitive));
  }
});

test("QR generation uses configuration, ignores Host, and rejects off-origin overrides", () => {
  const request = (baseUrl?: unknown) =>
    ({
      query: baseUrl === undefined ? {} : { baseUrl },
      get: () => assert.fail("Host must not determine QR URLs"),
    }) as unknown as Request;
  assert.equal(resolveBaseUrl(request()), env.QR_BASE_URL);
  assert.equal(resolveBaseUrl(request(env.QR_BASE_URL + "/")), env.QR_BASE_URL);
  for (const url of [
    "https://attacker.example.test",
    env.QR_BASE_URL + "/other",
    [env.QR_BASE_URL],
    "javascript:alert(1)",
  ])
    assert.throws(() => resolveBaseUrl(request(url)));
});

test("upload deletion resolves inside the configured upload root", () => {
  assert.equal(
    resolvePublicPath("/uploads/menu/admin/tea.png"),
    path.join(env.UPLOAD_DIR, "menu/admin/tea.png"),
  );
  assert.throws(() => resolvePublicPath("/uploads/../../outside"));
  assert.throws(() => resolvePublicPath("/other/private"));
});

test("dashboard and catalogue cache keys change with the deployment namespace", () => {
  const before = [
    getDashboardCacheKey("summary", []),
    getCustomerMenuCacheKey(),
    getCustomerMenuCachePattern(),
  ];
  const id = env.DEPLOYMENT_ID;
  try {
    env.DEPLOYMENT_ID = "another-deployment";
    const after = [
      getDashboardCacheKey("summary", []),
      getCustomerMenuCacheKey(),
      getCustomerMenuCachePattern(),
    ];
    for (let i = 0; i < before.length; i++) assert.notEqual(before[i], after[i]);
  } finally {
    env.DEPLOYMENT_ID = id;
  }
});
