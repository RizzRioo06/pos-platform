// End-to-end API/database verification for the disposable LOCAL demo only. No browser/hardware work.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, writeFile, access } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const backend = resolve(root, "backend_pos"),
  require = createRequire(resolve(backend, "package.json"));
process.env.TS_NODE_PROJECT = resolve(backend, "tsconfig.json");
require("ts-node/register/transpile-only");
const { assertDemoTarget, DEMO_OWNER } = require(resolve(backend, "src/demo/target.ts"));
const { Client } = require("pg"),
  { parse } = require("dotenv");
const frontendRequire = createRequire(resolve(root, "frontend_pos/package.json"));
const { io } = frontendRequire("socket.io-client");
const values = parse(readFileSync(resolve(backend, ".env.demo")));
assertDemoTarget(values, backend);
const base = "http://127.0.0.1:4002";
try {
  await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) });
  throw new Error("Stop the demo API before running test:demo.");
} catch (error) {
  if (error.message === "Stop the demo API before running test:demo.") throw error;
}
const db = new Client({ connectionString: values.DATABASE_URL });
await db.connect();
const uploads = resolve(backend, values.UPLOAD_DIR),
  markerFile = resolve(uploads, ".demo-owner.json");
const command = (action, ...extra) =>
  spawnSync(process.execPath, ["scripts/demo-command.mjs", action, ...extra], {
    cwd: root,
    encoding: "utf8",
    timeout: 70000,
  });
const reset = () => {
  const result = command("reset", "--confirm=pos_platform_demo");
  assert.equal(result.status, 0, "Guarded local demo reset failed");
};
const state = async () =>
  (await db.query('SELECT * FROM "DemoState" WHERE id=$1', ["workspace"])).rows[0];
const counts = async () =>
  (
    await db.query(
      'SELECT (SELECT count(*) FROM "Order")::int AS orders, (SELECT count(*) FROM "MenuItem")::int AS menus, (SELECT count(*) FROM ingredients)::int AS ingredients, (SELECT count(*) FROM "Table")::int AS tables',
    )
  ).rows[0];
let child;
let staffSocket;
async function connectStaff(token, accepted) {
  const socket = io(`${base}/staff`, {
    transports: ["websocket"],
    reconnection: false,
    timeout: 3000,
    auth: { token },
  });
  await new Promise((done, reject) => {
    socket.once("connect", () =>
      accepted ? done() : reject(new Error("Stale demo socket accepted")),
    );
    socket.once("connect_error", () =>
      accepted ? reject(new Error("Current demo socket rejected")) : done(),
    );
  });
  return socket;
}
async function start() {
  child = spawn(process.execPath, ["dist/src/server.js"], {
    cwd: backend,
    env: { ...process.env, ...values },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", () => {});
  await new Promise((done, reject) => {
    const timeout = setTimeout(() => reject(new Error("Demo API did not start")), 10000);
    child.once("exit", () => {
      clearTimeout(timeout);
      reject(new Error("Demo API exited before readiness"));
    });
    child.once("error", reject);
    child.stdout.on("data", (chunk) => {
      if (String(chunk).includes("Server running at")) {
        clearTimeout(timeout);
        done();
      }
    });
  });
}
async function stop() {
  if (!child || child.exitCode !== null) return;
  const running = child;
  await new Promise((done, reject) => {
    const timeout = setTimeout(() => {
      running.kill("SIGKILL");
      reject(new Error("Demo API did not stop gracefully"));
    }, 5000);
    running.once("exit", (code) => {
      clearTimeout(timeout);
      code === 0 ? done() : reject(new Error("Demo API stop failed"));
    });
    running.kill("SIGTERM");
  });
  child = null;
}
async function request(path, { method = "GET", token, body, headers = {} } = {}) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

let total = 0;
const pass = (label) => {
  total++;
  console.log(`PASS: ${label}`);
};
try {
  reset();
  const initial = await state();
  assert.equal(initial.owner, DEMO_OWNER);
  assert.deepEqual(await counts(), { orders: 31, menus: 15, ingredients: 15, tables: 6 });
  assert.equal(Number((await db.query("SELECT count(*) FROM recipe_items")).rows[0].count), 51);
  assert.ok(Number((await db.query('SELECT count(*) FROM "OrderItemModifier"')).rows[0].count) > 0);
  assert.ok(Number((await db.query('SELECT count(*) FROM "OrderItemAddOn"')).rows[0].count) > 0);
  const balances = await db.query(
    "SELECT i.id, i.current_stock, sum(b.remaining_quantity) AS remaining FROM ingredients i JOIN inventory_batches b ON b.ingredient_id=i.id GROUP BY i.id",
  );
  for (const row of balances.rows)
    assert.ok(Math.abs(row.current_stock - row.remaining) < 0.000001);
  assert.ok(
    Number((await db.query("SELECT count(*) FROM inventory_batch_usages")).rows[0].count) > 0,
  );
  pass("fictional catalogue, recipes, customized orders and balanced FIFO inventory");

  await db.query('UPDATE "ShopSettings" SET name=$1 WHERE id=$2', ["Edited Demo Cafe", "shop"]);
  assert.equal(command("seed").status, 0);
  assert.equal((await state()).generation, initial.generation);
  assert.equal(
    (await db.query('SELECT name FROM "ShopSettings" WHERE id=$1', ["shop"])).rows[0].name,
    "Edited Demo Cafe",
  );
  assert.equal(command("reset").status, 1);
  pass("repeat seed preserves edits and reset requires the database-name confirmation");

  const savedMarker = await readFile(markerFile, "utf8");
  await writeFile(markerFile, JSON.stringify({ owner: "unowned", database: "pos_platform_demo" }));
  try {
    assert.equal(command("reset", "--confirm=pos_platform_demo").status, 1);
    assert.equal((await state()).generation, initial.generation);
  } finally {
    await writeFile(markerFile, savedMarker);
  }
  await db.query('UPDATE "DemoState" SET owner=$1 WHERE id=$2', ["unowned", "workspace"]);
  try {
    assert.equal(command("reset", "--confirm=pos_platform_demo").status, 1);
    assert.equal((await counts()).orders, 31);
  } finally {
    await db.query('UPDATE "DemoState" SET owner=$1 WHERE id=$2', [DEMO_OWNER, "workspace"]);
  }
  await db.query('DELETE FROM "DemoState" WHERE id=$1', ["workspace"]);
  try {
    assert.equal(command("seed").status, 1);
    assert.equal((await counts()).menus, 15);
  } finally {
    await db.query(
      'INSERT INTO "DemoState" (id,owner,generation,"seededAt") VALUES ($1,$2,$3,$4)',
      [initial.id, initial.owner, initial.generation, initial.seededAt],
    );
  }
  pass("unowned filesystem/database and nonempty unmarked targets refuse replacement");

  await db.query(
    `ALTER TABLE "ShopSettings" ADD CONSTRAINT demo_test_fixture_failure CHECK (name <> 'Maple Demo Cafe') NOT VALID`,
  );
  try {
    assert.equal(command("reset", "--confirm=pos_platform_demo").status, 1);
    assert.equal((await state()).generation, initial.generation);
    assert.deepEqual(await counts(), { orders: 31, menus: 15, ingredients: 15, tables: 6 });
    assert.equal(await readFile(markerFile, "utf8"), savedMarker);
    await access(resolve(uploads, "menu/demo/milk-tea.svg"));
  } finally {
    await db.query('ALTER TABLE "ShopSettings" DROP CONSTRAINT demo_test_fixture_failure');
  }
  pass("caught fixture failure rolls back database reset and restores the owned upload tree");

  await writeFile(
    markerFile,
    JSON.stringify({ ...JSON.parse(savedMarker), generation: randomUUID() }),
  );
  try {
    assert.equal(command("seed").status, 1);
    await assert.rejects(start(), /Demo API exited before readiness/);
  } finally {
    await writeFile(markerFile, savedMarker);
  }
  pass("mismatched upload/database generations refuse seed and API startup");

  await start();
  const runtime = await request("/runtime");
  assert.equal(runtime.status, 200);
  assert.equal(runtime.body.data.demoMode, true);
  assert.equal(runtime.headers.get("cache-control"), "no-store");
  const accounts = runtime.body.data.accounts;
  assert.equal(accounts.length, 2);
  const logins = {};
  for (const account of accounts) {
    const result = await request("/auth/login", {
      method: "POST",
      body: { email: account.email, password: account.password },
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.user.role, account.role);
    logins[account.role] = result.body.data.token;
  }
  assert.equal((await request("/settings/shop/admin", { token: logins.WAITER })).status, 403);
  assert.equal((await request("/settings/shop/admin", { token: logins.ADMIN })).status, 200);
  assert.equal(
    (await request("/settings/shop/receipt", { token: logins.WAITER })).body.data.isDemo,
    true,
  );
  pass("runtime notice, public demo logins, role boundaries and immutable receipt flag");
  staffSocket = await connectStaff(logins.ADMIN, true);

  const active = (
    await db.query(
      'SELECT id,"orderType","grandTotal" FROM "Order" WHERE status=$1 AND "paymentStatus"=$2',
      ["OPEN", "UNPAID"],
    )
  ).rows;
  const cash = active.find((order) => order.orderType === "TAKEAWAY"),
    prompt = active.find((order) => order.orderType === "DELIVERY");
  for (const [order, method] of [
    [cash, "CASH"],
    [prompt, "PROMPTPAY"],
  ]) {
    const result = await request("/payments/confirm", {
      method: "PATCH",
      token: logins.WAITER,
      body: {
        orderIds: [order.id],
        paymentMethod: method,
        expectedTotal: Number(order.grandTotal),
        ...(method === "CASH" ? { receivedAmount: Number(order.grandTotal) + 20 } : {}),
        paymentNote: "visitor note",
      },
    });
    assert.equal(result.status, 200);
    assert.ok(result.body.data.paymentNote.startsWith("SIMULATED PAYMENT - NO MONEY MOVED"));
    assert.equal(
      (await db.query('SELECT "paymentNote" FROM "Order" WHERE id=$1', [order.id])).rows[0]
        .paymentNote,
      result.body.data.paymentNote,
    );
  }
  pass("cash and PromptPay use the existing atomic workflow with server-owned simulation labels");

  const print = await request("/print-jobs", {
    method: "POST",
    token: logins.WAITER,
    body: {
      orderId: cash.id,
      printType: "RECEIPT",
      payload: { receiptProfile: { isDemo: false }, orders: [] },
    },
  });
  assert.equal(print.status, 201);
  assert.equal(print.body.data.payload.demoMode, true);
  assert.equal(print.body.data.payload.receiptProfile.isDemo, true);
  const menu = (await db.query('SELECT id FROM "MenuItem" WHERE "sku"=$1', ["DEMO-KITCHEN-01"])).rows[0];
  const table = (await db.query('SELECT id FROM "Table" WHERE name=$1', ["Table 1"])).rows[0];
  const qr = await fetch(`${base}/api/v1/qr/table/${table.id}`);
  assert.equal(qr.status, 200);
  assert.ok((await qr.text()).includes("DEMO - TEMPORARY DATA"));
  const photo = await fetch(`${base}/uploads/menu/demo/milk-tea.svg`, {
    headers: { Origin: values.PUBLIC_BASE_URL },
  });
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("access-control-allow-origin"), values.PUBLIC_BASE_URL);
  const newOrder = await request("/orders", {
    method: "POST",
    headers: { "Idempotency-Key": randomUUID() },
    body: {
      orderType: "DINE_IN",
      tableId: table.id,
      items: [{ menuItemId: menu.id, quantity: 1 }],
    },
  });
  assert.equal(newOrder.status, 201);
  const kitchen = (
    await db.query('SELECT payload FROM "PrintJob" WHERE "orderId"=$1 AND "printType"=$2', [
      newOrder.body.data.id,
      "KITCHEN",
    ])
  ).rows[0];
  assert.equal(kitchen.payload.demoMode, true);
  pass("receipt snapshots and new kitchen jobs keep the demo marker");
  const linkedChoice = (
    await db.query(
      `SELECT m.id AS "menuId", o.id AS "optionId"
    FROM "MenuItem" m JOIN "MenuItemModifierGroup" a ON a."menuItemId"=m.id
    JOIN "ModifierOption" o ON o."modifierGroupId"=a."modifierGroupId"
    WHERE m."nameEn"=$1 AND o."nameEn"=$2`,
      ["Rice Set Meal", "Extra rice"],
    )
  ).rows[0];
  const customized = await request("/orders", {
    method: "POST",
    headers: { "Idempotency-Key": randomUUID() },
    body: {
      orderType: "DINE_IN",
      tableId: table.id,
      items: [
        {
          menuItemId: linkedChoice.menuId,
          quantity: 1,
          modifierOptionIds: [linkedChoice.optionId],
        },
      ],
    },
  });
  assert.equal(customized.status, 201);
  assert.equal(Number(customized.body.data.subtotal), 95);
  pass("seeded required modifier group and linked extra-rice option accept customer orders");

  const canary = resolve(uploads, "visitor-demo-file.txt");
  await writeFile(canary, "Fictional visitor upload");
  assert.equal(command("reset", "--confirm=pos_platform_demo").status, 1);
  assert.equal((await state()).generation, initial.generation);
  await access(canary);
  pass("live API shared lock blocks reset without touching visitor data");
  const oldToken = logins.ADMIN;
  await stop();
  assert.equal(staffSocket.connected, false);
  reset();
  const fresh = await state();
  assert.notEqual(fresh.generation, initial.generation);
  assert.deepEqual(await counts(), { orders: 31, menus: 15, ingredients: 15, tables: 6 });
  assert.equal(
    (await db.query('SELECT count(*) FROM "Table" WHERE id=$1', [table.id])).rows[0].count,
    "0",
  );
  assert.equal(Number((await db.query('SELECT count(*) FROM "PrintJob"')).rows[0].count), 0);
  await assert.rejects(access(canary));
  assert.equal(
    (await db.query('SELECT count(*) FROM "MenuItem" WHERE id=$1', [menu.id])).rows[0].count,
    "0",
  );
  await start();
  assert.equal((await request("/auth/me", { token: oldToken })).status, 401);
  const staleSocket = await connectStaff(oldToken, false);
  staleSocket.disconnect();
  const stale = await request("/orders", {
    method: "POST",
    headers: { "Idempotency-Key": randomUUID() },
    body: {
      orderType: "DINE_IN",
      tableId: table.id,
      items: [{ menuItemId: menu.id, quantity: 1 }],
    },
  });
  assert.ok([400, 404].includes(stale.status));
  assert.equal((await counts()).orders, 31);
  pass("reset restores fixtures/uploads and rejects old JWTs, cart references and print jobs");
  pass(
    "staff sockets disconnect at shutdown and stale-generation socket authentication is refused",
  );
  console.log(
    `PASS: ${total} local demo integration scenarios. API stopped; clean fixtures remain ready.`,
  );
} finally {
  staffSocket?.disconnect();
  await stop();
  await db.end();
}
