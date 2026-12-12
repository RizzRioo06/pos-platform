import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import type { ShopSettings } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { resolvePublicPath } from "../../src/utils/file";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

let server: TestServer;
let original: ShopSettings | null;
const uploads: string[] = [];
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
  const receipt = await request("/shop/receipt", waiter());
  assert.equal(receipt.body.data.taxId, first.taxId);
  assert.equal(receipt.body.data.receiptHeader, second.receiptHeader);
  assert.equal("wifiPassword" in receipt.body.data, false);
  assert.equal("publishGuestWifi" in receipt.body.data, false);
  assert.equal(receipt.headers.get("cache-control"), "no-store");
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
});
