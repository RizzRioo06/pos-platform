import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import path from "node:path";
import fixture from "../../prisma/demo/catalogue.json";
import { assertDemoTarget } from "../../src/demo/target";
import { readDeployment } from "../../src/config/deployment";
import { env } from "../../src/config/env";
import { setDemoGeneration } from "../../src/demo/generation";
import { signToken, verifyToken } from "../../src/utils/jwt";
import { publicRuntimeInfo } from "../../src/demo/runtime";
import { demoPaymentNote, demoPrintPayload } from "../../src/demo/presentation";

const demo = {
  NODE_ENV: "development",
  DEPLOYMENT_ID: "pos-platform-demo",
  DEMO_MODE: "true",
  HOST: "127.0.0.1",
  PORT: "4002",
  DATABASE_URL: "postgresql://pos_demo:unit-only@127.0.0.1:55434/pos_platform_demo",
  JWT_SECRET: "a".repeat(64),
  UPLOAD_DIR: "../.local/demo-uploads",
  PUBLIC_BASE_URL: "http://127.0.0.1:5175",
  QR_BASE_URL: "http://127.0.0.1:5175",
  CORS_ORIGIN: "http://127.0.0.1:5175,http://localhost:5175",
  REDIS_URL: "",
};
test("demo targeting rejects normal/test/remote databases, production mode and unrelated upload roots", () => {
  assert.doesNotThrow(() => readDeployment(demo));
  for (const override of [
    { NODE_ENV: "production" },
    { DEMO_MODE: "false" },
    { DEPLOYMENT_ID: "another-shop" },
    { HOST: "0.0.0.0" },
    { PORT: "4000" },
    { DATABASE_URL: "postgresql://pos_demo:unit-only@127.0.0.1:55432/pos_local" },
    { DATABASE_URL: "postgresql://pos_demo:unit-only@127.0.0.1:55433/pos_platform_test" },
    { DATABASE_URL: "postgresql://pos_demo:unit-only@remote.example.test:55434/pos_platform_demo" },
    {
      DATABASE_URL:
        "postgresql://pos_demo:unit-only@127.0.0.1:55434/pos_platform_demo?schema=other",
    },
    { UPLOAD_DIR: "public/uploads" },
    { PUBLIC_BASE_URL: "http://127.0.0.1:5173" },
    { REDIS_URL: "redis://127.0.0.1:56379" },
  ])
    assert.throws(() => assertDemoTarget({ ...demo, ...override }), /Refusing demo operation/);
  assert.throws(() => readDeployment({ ...demo, DEMO_MODE: "yes" }), /DEMO_MODE/);
  assert.throws(() => readDeployment({ ...demo, DEMO_MODE: "false" }), /DEMO_MODE/);
});

test("demo tokens expire at reset and normal authentication retains its existing behavior", () => {
  const previous = env.DEMO_MODE;
  try {
    env.DEMO_MODE = true;
    setDemoGeneration("first-generation");
    const token = signToken({ sub: "demo-user", role: "ADMIN" });
    assert.equal(verifyToken(token).demoGeneration, "first-generation");
    setDemoGeneration("second-generation");
    assert.throws(() => verifyToken(token), /reset/);
    assert.equal(verifyToken(signToken({ sub: "demo-user", role: "WAITER" })).role, "WAITER");
    env.DEMO_MODE = false;
    assert.equal(
      verifyToken(signToken({ sub: "normal-user", role: "ADMIN" })).demoGeneration,
      undefined,
    );
  } finally {
    env.DEMO_MODE = previous;
    setDemoGeneration(null);
  }
});

test("public demo credentials and immutable simulation markers are exposed only in demo mode", () => {
  const previous = env.DEMO_MODE;
  try {
    env.DEMO_MODE = false;
    assert.deepEqual(publicRuntimeInfo(), { demoMode: false });
    assert.equal(demoPaymentNote("  cashier note  "), "cashier note");
    assert.deepEqual(demoPrintPayload({ id: "order" }), { id: "order" });
    env.DEMO_MODE = true;
    setDemoGeneration("fixture-generation");
    const info = publicRuntimeInfo();
    assert.equal(info.accounts?.length, 2);
    assert.ok(info.accounts?.some((account) => account.role === "WAITER"));
    assert.ok(
      demoPaymentNote("try to replace the notice")?.startsWith(
        "SIMULATED PAYMENT - NO MONEY MOVED",
      ),
    );
    assert.equal(demoPrintPayload({ id: "order" }).demoMode, true);
  } finally {
    env.DEMO_MODE = previous;
    setDemoGeneration(null);
  }
});

test("reviewed demo fixture contains valid references, required/linked modifiers, inventory and only selected local photos", () => {
  const menus = new Map(fixture.menuItems.map((row) => [row.key, row]));
  const ingredients = new Set(fixture.ingredients.map((row) => row.key));
  const groups = new Set(fixture.modifierGroups.map((row) => row.key));
  assert.equal(menus.size, 15);
  assert.equal(ingredients.size, 15);
  assert.equal(fixture.categories.length, 5);
  assert.ok(fixture.menuModifierGroups.some((row) => row.minSelection > 0 && row.defaultOptionKey));
  assert.ok(fixture.modifierOptions.some((row) => row.linkedMenuKey));
  assert.ok(fixture.menuItems.some((row) => row.hasStockTracking && row.isDailyItem));
  assert.equal(fixture.menuItems.filter((row) => row.image).length, 8);
  for (const row of fixture.menuItems)
    if (row.image) {
      assert.match(row.image, /^images\/menu-\d{3}\.jpg$/);
      assert.ok(!["menu-013", "menu-014", "menu-015"].includes(row.key));
      assert.ok(existsSync(path.resolve("prisma/demo/assets", path.basename(row.image))));
    }
  for (const row of fixture.recipes) {
    assert.ok(menus.has(row.menuKey));
    assert.ok(ingredients.has(row.ingredientKey));
    assert.ok(row.quantity > 0);
  }
  for (const row of fixture.modifierOptions) {
    assert.ok(groups.has(row.groupKey));
    assert.ok(!row.linkedMenuKey || menus.has(row.linkedMenuKey));
  }
  assert.ok(
    !/ah\s*nyar|ahnyar|postgres(?:ql)?:\/\/|BEGIN .*PRIVATE KEY/i.test(JSON.stringify(fixture)),
  );
});

test("LAN demo is an explicit private-interface opt-in and retains its database/upload boundaries", () => {
  const lan = {
    ...demo,
    DEMO_LAN_HOST: "192.168.1.20",
    HOST: "192.168.1.20",
    PUBLIC_BASE_URL: "http://192.168.1.20:5175",
    QR_BASE_URL: "http://192.168.1.20:5175",
    CORS_ORIGIN: "http://127.0.0.1:5175,http://localhost:5175,http://192.168.1.20:5175",
  };
  assert.equal(readDeployment(lan).DEMO_LAN_HOST, "192.168.1.20");
  for (const override of [
    { DEMO_LAN_HOST: "" },
    { DEMO_LAN_HOST: "8.8.8.8" },
    { DEMO_LAN_HOST: "192.168.1.999" },
    { HOST: "0.0.0.0" },
    { HOST: "127.0.0.1" },
    { DATABASE_URL: "postgresql://pos_demo:unused@192.168.1.20:55434/pos_platform_demo" },
    { UPLOAD_DIR: "public/uploads" },
    { DEMO_HOSTED: "true" },
    { DEMO_WORKSPACE_ID: "a".repeat(32) },
    { DEMO_MODE: "false" },
  ])
    assert.throws(
      () => readDeployment({ ...lan, ...override }),
      /Refusing demo|Invalid configuration/,
    );
});
