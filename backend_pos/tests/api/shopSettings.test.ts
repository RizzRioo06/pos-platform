import { createMenuItem } from "../../src/services/menu.service";
import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { randomUUID } from "node:crypto";
import { readdir, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { readFileSync } from "node:fs";
import { Prisma, type ShopSettings } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { resolvePublicPath } from "../../src/utils/file";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

let server: TestServer;
let original: ShopSettings | null;
const categoryId = randomUUID();
const deliverySessionId = randomUUID();
const keys: string[] = [];
const actorId = randomUUID();
const uploads: string[] = [];
const tableIds: string[] = [];
const orderIds: string[] = [];
const admin = () => signToken({ sub: randomUUID(), role: "ADMIN" });
const waiter = () => signToken({ sub: randomUUID(), role: "WAITER" });
const request = async (path: string, token?: string, body?: unknown) => {
  const response = await fetch(`${server.baseUrl}/api/v1/settings${path}`, {
    method: body === undefined ? "GET" : "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    headers: response.headers,
    body: (await response.json()) as any,
  };
};

before(async () => {
  assertSafeTestDatabase();
  original = await prisma.shopSettings.findUnique({ where: { id: "shop" } });
  await prisma.shopSettings.deleteMany({ where: { id: "shop" } });
  server = await startTestServer();
});
after(async () => {
  const deliveries = await prisma.order.findMany({
    where: { deliverySessionId },
    select: { id: true },
  });
  orderIds.push(...deliveries.map((row) => row.id));
  await prisma.auditEvent.deleteMany({ where: { actorId } });
  await prisma.orderIdempotencyKey.deleteMany({ where: { key: { in: keys } } });
  await prisma.printJob.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.menuItem.deleteMany({ where: { categoryId } });
  await prisma.category.deleteMany({ where: { id: categoryId } });
  await prisma.table.deleteMany({ where: { id: { in: tableIds } } });
  await prisma.shopSettings.deleteMany({ where: { id: "shop" } });
  if (original)
    await prisma.shopSettings.create({
      data: { ...original, previousOrdering: original.previousOrdering ?? Prisma.DbNull },
    });
  for (const path of uploads) await unlink(resolvePublicPath(path));
  await server?.close();
  await prisma.$disconnect();
});

test("empty-shop reads use neutral defaults without creating records or exposing private fields", async () => {
  const result = await request("/shop");
  assert.equal(result.status, 200);
  assert.equal(result.body.data.name, "Your shop");
  assert.equal(result.body.data.storefrontPreset, "SHOP");
  assert.equal(result.body.data.heroImageUrl, null);
  assert.equal(result.body.data.guestWifi, null);
  for (const key of [
    "wifiSsid",
    "wifiPassword",
    "taxId",
    "receiptHeader",
    "receiptFooter",
    "publishGuestWifi",
  ])
    assert.equal(key in result.body.data, false);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal((await request("/shop/admin")).status, 401);
  assert.equal((await request("/shop/admin", waiter())).status, 403);
  assert.equal((await request("/shop/admin", admin())).body.data.publishGuestWifi, false);
  assert.equal((await request("/shop/receipt")).status, 401);
  assert.equal((await request("/shop/receipt", waiter())).status, 200);
  assert.equal(await prisma.shopSettings.count(), 0);
});

test("shop profile writes are admin-only and reject deployment, theme, unsafe URL and unknown fields", async () => {
  assert.equal((await request("/shop", undefined, { name: "Willow Tea" })).status, 401);
  assert.equal((await request("/shop", waiter(), { name: "Willow Tea" })).status, 403);
  for (const body of [
    {},
    { name: "" },
    { theme: "dark" },
    { productName: "Other Product" },
    { apiBaseUrl: "https://api.example.test" },
    { logoUrl: "https://image.example.test/logo.png" },
    { logoUrl: "/uploads/images/../private.png" },
    { websiteUrl: "javascript:alert(1)" },
    { facebookLink: "https://user:password@example.test" },
    { email: "invalid" },
    { publishGuestWifi: "true" },
  ]) {
    assert.equal((await request("/shop", admin(), body)).status, 400);
  }
  assert.equal(await prisma.shopSettings.count(), 0);
});

test("two fictional shop configurations persist through the same API and omitted fields survive PATCH", async () => {
  const first = {
    name: "Willow Tea & Café",
    address: "1 Fictional Lane",
    phone: "0000000001",
    email: "hello@example.invalid",
    websiteUrl: "https://willow.example.invalid",
    taxId: "DEMO-TAX-1",
    receiptHeader: "Welcome to Willow",
    receiptFooter: "Thank you",
    wifiSsid: "Willow Guest",
    wifiPassword: "fictional-wifi-password",
    lineId: "@willow_demo",
  };
  assert.equal((await request("/shop", admin(), first)).status, 200);
  const saved = await request("/shop/admin", admin());
  for (const [key, value] of Object.entries(first)) assert.equal(saved.body.data[key], value);
  assert.equal(saved.body.data.publishGuestWifi, false);
  assert.equal((await request("/showcase", admin(), { showPublicPrices: false })).status, 200);
  const second = {
    name: "Juniper Coffee",
    logoUrl: "/uploads/images/demo-juniper.png",
    receiptHeader: "Juniper welcomes you",
    receiptFooter: "See you again",
  };
  const changed = await request("/shop", admin(), second);
  assert.equal(changed.status, 200);
  assert.equal(changed.body.data.address, first.address);
  assert.equal(changed.body.data.wifiPassword, first.wifiPassword);
  assert.equal(changed.body.data.showPublicPrices, false);
  assert.equal((await request("/shop")).body.data.name, second.name);
  assert.equal((await request("/shop")).body.data.lineId, first.lineId);
  const receipt = await request("/shop/receipt", waiter());
  assert.equal(receipt.body.data.taxId, first.taxId);
  assert.equal(receipt.body.data.receiptHeader, second.receiptHeader);
  assert.equal("wifiPassword" in receipt.body.data, false);
  assert.equal("publishGuestWifi" in receipt.body.data, false);
  assert.equal(receipt.headers.get("cache-control"), "no-store");
});

test("table QR uses an escaped configured name and the deployment URL", async () => {
  await request("/shop", admin(), { name: 'Maple <Tea> & "Cafe"' });
  const table = await prisma.table.create({ data: { name: "Fictional Table" } });
  tableIds.push(table.id);
  const response = await fetch(`${server.baseUrl}/api/v1/qr/table/${table.id}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const svg = await response.text();
  assert.ok(svg.includes("Maple &lt;Tea&gt; &amp; &quot;Cafe&quot;"));
  assert.equal(svg.includes("<Tea>"), false);
  assert.equal(svg.includes("AHNYAR"), false);
});

test("queued receipt snapshots server-owned identity and excludes private Wi-Fi", async () => {
  await request("/shop", admin(), { name: "Maple Cafe", receiptFooter: "See you soon" });
  const order = await prisma.order.create({
    data: {
      orderNumber: `PROFILE-${randomUUID()}`,
      orderType: "TAKEAWAY",
      subtotal: 1,
      grandTotal: 1,
    },
  });
  orderIds.push(order.id);
  const response = await fetch(`${server.baseUrl}/api/v1/print-jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${waiter()}` },
    body: JSON.stringify({
      orderId: order.id,
      printType: "RECEIPT",
      payload: {
        shopName: "Spoofed",
        receiptProfile: { name: "Spoofed", wifiPassword: "private" },
        orders: [],
      },
    }),
  });
  assert.equal(response.status, 201);
  const job = ((await response.json()) as any).data;
  assert.equal(job.payload.shopName, "Maple Cafe");
  assert.equal(job.payload.receiptProfile.receiptFooter, "See you soon");
  assert.equal("wifiPassword" in job.payload.receiptProfile, false);
  await request("/shop", admin(), { name: "Next Shop" });
  const saved = await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } });
  assert.equal((saved.payload as any).receiptProfile.name, "Maple Cafe");
});

test("bootstrap migration neutralizes only the untouched inherited profile", async () => {
  const sql = readFileSync(
    "prisma/migrations/20261212150000_neutralize_unconfigured_import_profile/migration.sql",
    "utf8",
  );
  const profile = await prisma.shopSettings.findUniqueOrThrow({ where: { id: "shop" } });
  try {
    for (const configured of [false, true]) {
      await prisma.shopSettings.delete({ where: { id: "shop" } });
      const stamp = new Date("2026-01-01T00:00:00Z");
      await prisma.shopSettings.create({
        data: {
          id: "shop",
          name: "Ahnyar House",
          createdAt: stamp,
          updatedAt: stamp,
          address: configured ? "Fictional configured address" : null,
        },
      });
      await prisma.$executeRawUnsafe(sql);
      const result = await prisma.shopSettings.findUniqueOrThrow({ where: { id: "shop" } });
      assert.equal(result.name, configured ? "Ahnyar House" : "Your shop");
    }
  } finally {
    await prisma.shopSettings.delete({ where: { id: "shop" } });
    await prisma.shopSettings.create({
      data: { ...profile, previousOrdering: profile.previousOrdering ?? Prisma.DbNull },
    });
  }
});

test("guest Wi-Fi stays private until explicitly published and opt-out does not erase admin credentials", async () => {
  const hidden = await request("/shop");
  assert.equal(hidden.body.data.guestWifi, null);
  assert.equal(JSON.stringify(hidden.body.data).includes("fictional-wifi-password"), false);
  assert.equal((await request("/shop", admin(), { publishGuestWifi: true })).status, 200);
  const visible = await request("/shop");
  assert.deepEqual(visible.body.data.guestWifi, {
    ssid: "Willow Guest",
    password: "fictional-wifi-password",
  });
  assert.equal((await request("/shop", admin(), { wifiSsid: null })).status, 400);
  await assert.rejects(
    prisma.shopSettings.update({ where: { id: "shop" }, data: { wifiSsid: null } }),
  );
  assert.equal((await request("/shop", admin(), { publishGuestWifi: false })).status, 200);
  assert.equal((await request("/shop")).body.data.guestWifi, null);
  assert.equal(
    (await request("/shop/admin", admin())).body.data.wifiPassword,
    "fictional-wifi-password",
  );
  assert.equal((await request("/shop", admin(), { email: null, receiptFooter: null })).status, 200);
  assert.equal((await request("/shop/admin", admin())).body.data.receiptFooter, null);
});

test("logo upload reuses protected image storage and its saved URL is returned publicly", async () => {
  const file = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6cQAAAAASUVORK5CYII=",
    "base64",
  );
  const upload = async (token: string) => {
    const form = new FormData();
    form.append("image", new Blob([file], { type: "image/png" }), "demo-shop-logo.png");
    return fetch(`${server.baseUrl}/api/v1/uploads/image`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
  };
  assert.equal((await upload(waiter())).status, 403);
  const response = await upload(admin());
  assert.equal(response.status, 200);
  const url = ((await response.json()) as any).data.url as string;
  uploads.push(url);
  assert.match(url, /^\/uploads\/images\/[a-zA-Z0-9_-]+\.png$/);
  assert.equal((await request("/shop", admin(), { logoUrl: url })).status, 200);
  assert.equal((await request("/shop")).body.data.logoUrl, url);
  const table = await prisma.table.create({ data: { name: "Logo QR Fixture" } });
  tableIds.push(table.id);
  const qr = await fetch(`${server.baseUrl}/api/v1/qr/table/${table.id}`);
  assert.equal(qr.status, 200);
  assert.ok((await qr.text()).includes(`data:image/png;base64,${file.toString("base64")}`));
});

test("rejected image uploads leave no partial files and the API remains usable", async () => {
  const directory = dirname(resolvePublicPath("/uploads/images/unused.png"));
  const before = (await readdir(directory)).sort();
  for (const [field, type, size, message] of [
    ["image", "image/svg+xml", 32, "Unsupported file type"],
    ["image", "image/png", 5 * 1024 * 1024 + 1, "File too large"],
    ["unexpected", "image/png", 32, "File upload error"],
  ] as const) {
    const form = new FormData();
    form.append(field, new Blob([new Uint8Array(size)], { type }), "rejected-test-image.png");
    const response = await fetch(`${server.baseUrl}/api/v1/uploads/image`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin()}` },
      body: form,
    });
    assert.equal(response.status, 400);
    assert.ok(((await response.json()) as any).message.includes(message));
    assert.deepEqual((await readdir(directory)).sort(), before);
    assert.equal((await fetch(`${server.baseUrl}/health`)).status, 200);
  }
});

test("ordering defaults are private, versioned and independent of the shop profile", async () => {
  const token = signToken({ sub: actorId, role: "ADMIN" });
  assert.equal((await request("/ordering")).status, 401);
  const { settings, presets, timeZone } = (await request("/ordering", waiter())).body.data;
  assert.equal(timeZone, "Asia/Bangkok");
  assert.deepEqual(settings, {
    version: 0,
    stockedProductDefault: false,
    tableOrdering: true,
    automaticKitchen: true,
    printReceiptByDefault: true,
    acceptCash: true,
    acceptPromptPay: true,
    defaultOrderType: "DINE_IN",
    defaultBoxFee: 5,
    defaultDeliveryFee: 10,
    opensAt: "05:00",
    closesAt: "21:00",
  });
  assert.deepEqual(settings, { version: 0, ...presets.tableService });
  const draft = { ...settings, ...presets.counterService };
  assert.equal((await request("/ordering", waiter(), draft)).status, 403);
  for (const invalid of [
    { timeZone: "UTC" },
    { opensAt: "24:00" },
    { opensAt: "21:00" },
    { closesAt: "7:15" },
    { defaultBoxFee: -1 },
    { defaultDeliveryFee: 0.001 },
    { defaultOrderType: "OTHER" },
    { stockedProductDefault: "false" },
    { previousOrdering: settings },
  ]) {
    assert.equal((await request("/ordering", token, { ...draft, ...invalid })).status, 400);
  }
  const beforeProfile = (await request("/shop/admin", token)).body.data;
  const responses = await Promise.all([
    request("/ordering", token, draft),
    request("/ordering", token, draft),
  ]);
  assert.deepEqual(responses.map((row) => row.status).sort(), [200, 409]);
  assert.equal(responses.find((row) => row.status === 409)?.body.code, "ORDERING_CHANGED");
  const saved = { ...draft, version: 1 };
  assert.deepEqual((await request("/ordering", token, saved)).body.data, saved);
  assert.equal(
    await prisma.auditEvent.count({ where: { action: "ORDERING_UPDATED", actorId } }),
    1,
  );
  assert.deepEqual((await request("/shop/admin", token)).body.data, beforeProfile);
  for (const path of ["/shop", "/shop/receipt"]) {
    const profile = (await request(path, waiter())).body.data;
    assert.equal("defaultDeliveryFee" in profile, false);
  }
  assert.deepEqual((await request("/delivery-fee")).body.data, { deliveryFee: 0 });
});

test("new items inherit the packaging fee and delivery quotes are checked once per unpaid session", async () => {
  const token = signToken({ sub: actorId, role: "ADMIN" });
  const settings = (await request("/ordering", token)).body.data.settings;
  const saved = await request("/ordering", token, {
    ...settings,
    opensAt: "00:00",
    closesAt: "00:00",
    defaultDeliveryFee: 12.25,
    defaultBoxFee: 3.5,
  });
  assert.equal(saved.status, 200);
  await prisma.category.create({
    data: { id: categoryId, nameEn: categoryId, nameMy: "Test", nameTh: "Test" },
  });
  const item = {
    categoryId,
    nameEn: "Tea",
    nameMy: "Test",
    nameTh: "Test",
    price: 20,
    boxFeeEnabled: true,
  };
  const menu = await createMenuItem(item);
  assert.equal(Number(menu.boxFee), 3.5);
  assert.equal(Number((await createMenuItem({ ...item, nameEn: "Coffee", boxFee: 0 })).boxFee), 0);
  const table = await prisma.table.create({
    data: { name: randomUUID(), availabilityMode: "MANUAL_CLOSED" },
  });
  tableIds.push(table.id);
  const tableResult = await fetch(server.baseUrl + "/api/v1/tables/" + table.id);
  const tableData = ((await tableResult.json()) as any).data;
  assert.equal(tableData.isActive, false);
  assert.equal(tableData.availabilitySource, "MANUAL");
  assert.equal(tableData.schedule.opensAt, "00:00");
  assert.equal(tableData.schedule.closesAt, "00:00");
  const quote = () => request("/delivery-fee?sessionId=" + deliverySessionId);
  assert.deepEqual((await quote()).body.data, { deliveryFee: 12.25 });
  const submit = async (deliveryFee: number, key = randomUUID()) => {
    keys.push(key);
    const response = await fetch(server.baseUrl + "/api/v1/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({
        orderType: "DELIVERY",
        customerName: "Test",
        deliveryAddress: "Demo lane",
        deliverySessionId,
        deliveryFee,
        items: [{ menuItemId: menu.id, quantity: 1 }],
      }),
    });
    return { status: response.status, body: (await response.json()) as any };
  };
  const manual = await fetch(server.baseUrl + "/api/v1/orders/manual", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + waiter() },
    body: JSON.stringify({
      orderType: "DELIVERY",
      customerName: "Test",
      deliveryAddress: "Demo lane",
      deliveryFee: 4.25,
      items: [{ menuItemId: menu.id, quantity: 1 }],
    }),
  });
  const manualBody = (await manual.json()) as any;
  assert.equal(manual.status, 201, JSON.stringify(manualBody));
  orderIds.push(manualBody.data.id);
  assert.equal(Number(manualBody.data.deliveryFee), 4.25);
  const stale = await submit(0);
  assert.equal(stale.status, 409, JSON.stringify(stale.body));
  assert.equal(stale.body.code, "DELIVERY_FEE_CHANGED");
  assert.equal(await prisma.order.count({ where: { deliverySessionId } }), 0);
  const key = randomUUID();
  const first = await submit(12.25, key);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.deepEqual((await quote()).body.data, { deliveryFee: 0 });
  assert.equal((await submit(12.25, key)).body.data.id, first.body.data.id);
  assert.equal((await submit(12.25)).status, 409);
  assert.equal((await submit(0)).status, 201);
  assert.equal(
    (
      await request("/ordering", token, {
        ...saved.body.data,
        defaultBoxFee: 0,
        defaultDeliveryFee: 0,
      })
    ).status,
    200,
  );
  assert.equal(
    Number((await prisma.menuItem.findUniqueOrThrow({ where: { id: menu.id } })).boxFee),
    3.5,
  );
  assert.equal(
    Number(
      (await prisma.order.findUniqueOrThrow({ where: { id: first.body.data.id } })).deliveryFee,
    ),
    12.25,
  );
});

test("only admins can publish a shop presentation, independently of fees, receipts and credentials", async () => {
  const token = admin();
  const otherSettings = async () =>
    Promise.all(
      ["/ordering", "/shop/receipt", "/showcase"].map(
        async (path) => (await request(path, token)).body.data,
      ),
    );
  const original = await otherSettings();
  const brand = {
    storefrontPreset: "RETAIL",
    brandColor: "#183a52",
    accentColor: "#EFBB32",
    heroTitle: "Everyday shoes",
    heroSubtitle: "New arrivals",
    heroDescription: "Shop our collection",
    heroButtonLabel: "Find a pair",
    heroImageUrl: "/uploads/images/fictional-hero.webp",
  };
  assert.equal((await request("/shop", waiter(), brand)).status, 403);
  assert.equal((await request("/shop", undefined, brand)).status, 401);
  for (const bad of [
    { storefrontPreset: "ADMIN" },
    { heroTitle: "X".repeat(81) },
    { heroButtonLabel: "X".repeat(41) },
    { brandColor: "red" },
    { accentColor: "#abc123;display:none" },
    { heroImageUrl: "https://example.test/image.jpg" },
    { heroImageUrl: "/uploads/images/../secret.png" },
    { heroImageUrl: "/uploads/images/script.svg" },
  ]) {
    assert.equal((await request("/shop", token, bad)).status, 400);
  }
  assert.equal((await request("/shop", token, brand)).status, 200);
  await request("/shop", token, { mapLink: "https://maps.example.test/shop" });
  const published = (await request("/shop")).body.data;
  for (const [key, value] of Object.entries(brand)) assert.equal(published[key], value);
  assert.equal("wifiPassword" in published, false);
  assert.deepEqual(await otherSettings(), original);
  const reset = await request("/shop", token, {
    heroTitle: "  ",
    heroImageUrl: null,
    accentColor: null,
    storefrontPreset: "SHOP",
  });
  assert.equal(reset.body.data.heroTitle, null);
  assert.equal(reset.body.data.heroImageUrl, null);
  assert.equal(reset.body.data.accentColor, null);
  assert.equal(reset.body.data.brandColor, brand.brandColor);
});

test("every public style supports table, counter and mixed service without changing identity", async () => {
  const token = signToken({ sub: actorId, role: "ADMIN" });
  const read = async () => (await request("/ordering", waiter())).body.data;
  const { presets } = await read();
  const mixed = {
    ...presets.counterService,
    tableOrdering: true,
    automaticKitchen: true,
    acceptPromptPay: false,
    defaultDeliveryFee: 17.25,
    opensAt: "20:00",
    closesAt: "02:00",
  };
  for (const storefrontPreset of ["FOOD", "RETAIL", "SHOP"]) {
    const before = await read();
    const brand = { storefrontPreset, heroTitle: "Test " + storefrontPreset };
    assert.equal((await request("/shop", token, brand)).status, 200);
    assert.deepEqual(await read(), before);
    const profile = (await request("/shop")).body.data;
    assert.equal(profile.storefrontPreset, storefrontPreset);
    assert.equal(profile.heroTitle, brand.heroTitle);
    for (const draft of [presets.tableService, presets.counterService, mixed]) {
      const { settings } = await read();
      const saved = await request("/ordering", token, { ...draft, version: settings.version });
      assert.equal(saved.status, 200);
      const current = await read();
      assert.deepEqual(current.settings, { ...draft, version: saved.body.data.version });
      assert.deepEqual(current.presets, presets);
      assert.deepEqual((await request("/shop")).body.data, profile);
    }
  }
});

test("suggestions preserve shop policy and administrators can restore one revision with conflict checks", async () => {
  const token = signToken({ sub: actorId, role: "ADMIN" });
  const read = async (auth = token) => (await request("/ordering", auth)).body.data;
  const { settings, suggestions } = await read();
  const custom = {
    ...settings,
    ...suggestions.restaurant,
    opensAt: "19:00",
    closesAt: "02:30",
    defaultDeliveryFee: 18.75,
    defaultBoxFee: 2.5,
    acceptPromptPay: false,
    printReceiptByDefault: false,
  };
  const initial = (await request("/ordering", token, custom)).body.data;
  let current = initial;
  for (const [name, defaultOrderType, tableOrdering, automaticKitchen, stockedProductDefault] of [
    ["cafe", "TAKEAWAY", false, true, false],
    ["mixed", "TAKEAWAY", true, true, false],
    ["restaurant", "DINE_IN", true, true, false],
    ["retail", "TAKEAWAY", false, false, true],
  ] as const) {
    const suggestion = { defaultOrderType, tableOrdering, automaticKitchen, stockedProductDefault };
    assert.deepEqual(suggestions[name], suggestion);
    const saved = await request("/ordering", token, { ...current, ...suggestion });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.data, { ...current, ...suggestion, version: current.version + 1 });
    assert.deepEqual((await read()).previousSettings, current);
    current = saved.body.data;
  }
  assert.equal("previousSettings" in (await read(waiter())), false);
  assert.equal("previousOrdering" in (await request("/shop", token)).body.data, false);
  assert.equal("previousOrdering" in (await request("/shop/admin", token)).body.data, false);
  const previous = (await read()).previousSettings;
  assert.equal((await request("/ordering", token, current)).status, 200);
  assert.deepEqual((await read()).previousSettings, previous);
  assert.equal((await request("/ordering", token, previous)).status, 409);
  const restore = { ...previous, version: current.version };
  assert.equal((await request("/ordering", waiter(), restore)).status, 403);
  const restored = await request("/ordering", token, restore);
  assert.deepEqual(restored.body.data, { ...initial, version: current.version + 1 });
  assert.deepEqual((await read()).previousSettings, current);
  assert.equal((await request("/ordering", token, restore)).status, 409);
  const legacy = { ...restored.body.data, stockedProductDefault: true };
  const retail = (await request("/ordering", token, legacy)).body.data;
  delete retail.stockedProductDefault;
  const updated = await request("/ordering", token, { ...retail, defaultBoxFee: 6 });
  assert.equal(updated.body.data.stockedProductDefault, true);
});
