import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { randomUUID } from "node:crypto";
import { readdir, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { readFileSync } from "node:fs";
import type { ShopSettings } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { resolvePublicPath } from "../../src/utils/file";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

let server: TestServer;
let original: ShopSettings | null;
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
  await prisma.printJob.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.table.deleteMany({ where: { id: { in: tableIds } } });
  await prisma.shopSettings.deleteMany({ where: { id: "shop" } });
  if (original) await prisma.shopSettings.create({ data: original });
  for (const path of uploads) await unlink(resolvePublicPath(path));
  await server?.close();
  await prisma.$disconnect();
});

test("empty-shop reads use neutral defaults without creating records or exposing private fields", async () => {
  const result = await request("/shop");
  assert.equal(result.status, 200);
  assert.equal(result.body.data.name, "Your shop");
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
    await prisma.shopSettings.create({ data: profile });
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
