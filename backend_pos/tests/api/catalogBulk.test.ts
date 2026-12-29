import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import test, { before, after } from "node:test";
import { prisma } from "../../src/config/prisma";
import { resolvePublicPath } from "../../src/utils/file";
import { signToken } from "../../src/utils/jwt";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

const actorId = randomUUID(),
  otherId = randomUUID(),
  categoryId = randomUUID(),
  destination = randomUUID(),
  groupId = randomUUID();
const admin = signToken({ sub: actorId, role: "ADMIN" }),
  other = signToken({ sub: otherId, role: "ADMIN" }),
  waiter = signToken({ sub: actorId, role: "WAITER" });
const names = { nameEn: "Test product", nameMy: "Test product", nameTh: "Test product" };
const photos = new Set<string>();
let server: TestServer;
before(async () => {
  assertSafeTestDatabase();
  server = await startTestServer();
  await prisma.category.createMany({
    data: [
      { id: categoryId, ...names },
      { id: destination, ...names, nameEn: "Destination" },
    ],
  });
});
after(async () => {
  assertSafeTestDatabase();
  await prisma.modifierGroup.deleteMany({ where: { id: groupId } });
  await prisma.menuItem.deleteMany({ where: { categoryId: { in: [categoryId, destination] } } });
  await prisma.category.deleteMany({ where: { id: { in: [categoryId, destination] } } });
  await prisma.auditEvent.deleteMany({ where: { actorId: { in: [actorId, otherId] } } });
  for (const url of photos) await unlink(resolvePublicPath(url));
  await server?.close();
  await prisma.$disconnect();
});
const create = async (extra = {}) =>
  prisma.menuItem.create({
    data: { categoryId, ...names, price: 10.1, sku: randomUUID().toUpperCase(), ...extra },
  });
const item = (id: string) => prisma.menuItem.findUniqueOrThrow({ where: { id } });
async function api(
  path: string,
  body?: unknown,
  token = admin,
  method = body === undefined ? "GET" : "POST",
) {
  const form = body instanceof FormData;
  const response = await fetch(server.baseUrl + "/api/v1/" + path, {
    method,
    headers: {
      ...(form ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: form ? body : JSON.stringify(body),
  });
  return { status: response.status, ...((await response.json()) as any) };
}
const preview = (input: unknown, token = admin) => api("catalog/bulk/preview", input, token);
const apply = (body: unknown, token = admin) => api("catalog/bulk/apply", body, token);
async function review(ids: string[], action: unknown, token = admin) {
  const items = await Promise.all(
    ids.map(async (id) => ({ id, updatedAt: (await item(id)).updatedAt })),
  );
  const input = { items, action };
  const response = await preview(input, token);
  assert.equal(response.status, 200, response.message);
  return { input, ...response.data };
}
const submit = ({ input, preview }: any, token = admin) => apply({ input, preview }, token);
const raise = { kind: "price", direction: "increase", unit: "percent", value: 5 };
test("only admins can preview or apply a strict, distinct selection", async () => {
  const product = await create();
  const row = { id: product.id, updatedAt: product.updatedAt };
  for (const token of ["", waiter]) {
    for (const run of [preview, apply])
      assert.equal((await run({}, token)).status, token ? 403 : 401);
    assert.equal(
      (await api("menu/admin?includeArchived=true", undefined, token)).status,
      token ? 403 : 401,
    );
  }
  for (const items of [[], [row, row], Array(501).fill(row)])
    assert.equal((await preview({ items, action: raise })).status, 400);
  for (const action of [
    { ...raise, value: -1 },
    { ...raise, value: 0.001 },
    { kind: "track", stock: 1.1 },
    { kind: "track", stock: -1 },
    { kind: "archive", price: 1 },
    { kind: "images", names: ["../unknown.png"] },
  ])
    assert.equal((await preview({ items: [row], action })).status, 400);
  assert.equal((await apply({ input: { items: [row], action: raise } })).status, 400);
});
test("decimal price preview is bound to actor and change, rounds once and replays safely", async () => {
  const a = await create(),
    b = await create({ price: 4 });
  const ids = [a.id, b.id];
  const bad = await review(ids, { ...raise, direction: "decrease", unit: "fixed", value: 5 });
  assert.equal(bad.preview, null);
  assert.match(bad.rows[1].issue, /price/);
  const ready = await review(ids, raise);
  assert.equal(ready.rows[0].after, "10.61");
  assert.equal((await item(a.id)).price.toString(), "10.1");
  assert.equal((await submit(ready, other)).status, 409);
  assert.equal(
    (await submit({ ...ready, input: { ...ready.input, action: { ...raise, value: 25 } } })).status,
    409,
  );
  const saved = await Promise.all([submit(ready), submit(ready)]);
  assert.deepEqual(saved.map((r) => r.data.duplicate).sort(), [false, true]);
  assert.equal((await item(a.id)).price.toString(), "10.61");
  assert.equal(
    await prisma.auditEvent.count({
      where: { entityId: ready.preview.id, action: "PRICE_CHANGED" },
    }),
    1,
  );
  const activity = await api("staff-activity?area=CatalogBulk&actorId=" + actorId);
  assert.equal(activity.data.events.find((e: any) => e.entityId === ready.preview.id).itemCount, 2);
  const drop = await review(ids, { ...raise, unit: "fixed", direction: "decrease", value: 1.25 });
  assert.equal((await submit(drop)).data.count, 2);
  assert.equal((await item(b.id)).price.toString(), "2.95");
});
test("conflicting category and routing edits cannot partially apply", async () => {
  const a = await create(),
    b = await create();
  const move = await review([a.id, b.id], { kind: "category", categoryId: destination });
  const route = await review([b.id], { kind: "kitchen", enabled: false }, other);
  assert.equal((await submit(route, other)).status, 200);
  assert.equal((await submit(move)).status, 409);
  assert.equal((await item(a.id)).categoryId, categoryId);
  assert.equal((await item(b.id)).sendToKitchen, false);
  assert.equal((await submit(await review([a.id, b.id], move.input.action))).data.count, 2);
  assert.equal((await item(a.id)).categoryId, destination);
});
test("opening counts preserve tracked items, block unavailable sales and keep variant tracking", async () => {
  const a = await create(),
    b = await create({
      hasStockTracking: true,
      stock: 5,
      productCode: randomUUID(),
      variantSize: "42",
    });
  const tracked = await review([a.id, b.id], { kind: "track", stock: 0 });
  assert.equal((await submit(tracked)).data.count, 1);
  assert.equal((await item(a.id)).isAvailable, false);
  assert.equal((await item(b.id)).stock, 5);
  assert.equal((await review([a.id, b.id], { kind: "availability", enabled: true })).preview, null);
  assert.equal((await review([a.id, b.id], { kind: "untrack" })).preview, null);
  assert.equal((await submit(await review([a.id], { kind: "untrack" }))).status, 200);
  assert.equal((await item(a.id)).stock, null);
  const logs = await prisma.productMovement.findMany({
    where: { menuItemId: a.id },
    orderBy: { id: "asc" },
  });
  assert.deepEqual(
    logs.map((l) => [l.before, l.after]),
    [
      [null, 0],
      [0, null],
    ],
  );
});
test("daily links follow availability and reversible archive, with no archived rows in default reads", async () => {
  const a = await create({ isDailyItem: true });
  await prisma.modifierGroup.create({
    data: {
      ...names,
      id: groupId,
      options: { create: { ...names, extraPrice: 2, linkedMenuItemId: a.id } },
    },
  });
  const linked = () =>
    prisma.modifierOption.findUniqueOrThrow({ where: { linkedMenuItemId: a.id } });
  for (const enabled of [false, true]) {
    assert.equal(
      (await submit(await review([a.id], { kind: "availability", enabled }))).status,
      200,
    );
    assert.equal((await linked()).isActive, enabled);
  }
  assert.equal((await submit(await review([a.id], { kind: "archive" }))).status, 200);
  assert.equal((await linked()).isActive, false);
  for (const path of ["menu", "menu/admin", "menu/admin?includeArchived=true"]) {
    assert.equal(
      (await api(path)).data.some((r: any) => r.id === a.id),
      path.includes("?"),
    );
  }
  assert.equal((await submit(await review([a.id], { kind: "restore" }))).status, 200);
  assert.equal((await linked()).isActive, true);
});
test("restore detects inactive categories and occupied variant combinations before saving", async () => {
  const productCode = randomUUID(),
    category = await prisma.category.create({ data: names });
  const variant = {
    productCode,
    variantSize: "L",
    variantColor: "Blue",
    hasStockTracking: true,
    stock: 2,
  };
  const a = await create({ ...variant, isActive: false });
  await create({ ...variant, variantColor: "blue" });
  assert.equal((await review([a.id], { kind: "restore" })).preview, null);
  try {
    await prisma.category.update({ where: { id: category.id }, data: { isActive: false } });
    await prisma.menuItem.update({ where: { id: a.id }, data: { categoryId: category.id } });
    assert.match((await review([a.id], { kind: "restore" })).rows[0].issue, /category/);
  } finally {
    await prisma.menuItem.update({ where: { id: a.id }, data: { categoryId } });
    await prisma.category.delete({ where: { id: category.id } });
  }
});
test("photos match by SKU, require the approved uploads and clean up rejected batches", async () => {
  const a = await create({ imageUrl: "/uploads/images/previous.png" }),
    b = await create();
  const ids = [a.id, b.id],
    fileNames = [a.sku!.toLowerCase() + ".png", b.sku + ".png"];
  const ready = await review(ids, { kind: "images", names: fileNames });
  assert.equal(
    (await review(ids, { kind: "images", names: [...fileNames].reverse() })).preview,
    null,
  );
  assert.equal((await submit(ready)).status, 400);
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6cQAAAAASUVORK5CYII=",
    "base64",
  );
  const upload = (names: string[], invalid = false) => {
    const form = new FormData();
    form.append("review", JSON.stringify({ input: ready.input, preview: ready.preview }));
    names.forEach((name, i) =>
      form.append(
        "images",
        new Blob([invalid && i === 1 ? "fake" : bytes], { type: "image/png" }),
        name,
      ),
    );
    return apply(form);
  };
  const directory = dirname(resolvePublicPath("/uploads/images/unused.png"));
  const files = async () => (await readdir(directory).catch(() => [])).sort();
  const before = await files();
  assert.equal((await upload([...fileNames].reverse())).status, 400);
  assert.equal((await upload(fileNames, true)).status, 400);
  assert.deepEqual(await files(), before);
  assert.equal((await item(a.id)).imageUrl, "/uploads/images/previous.png");
  assert.equal((await upload(fileNames)).data.count, 2);
  for (const id of ids) {
    const url = (await item(id)).imageUrl!;
    assert.match(url, /^\/uploads\/images\/[a-f0-9-]+\.png$/);
    photos.add(url);
  }
  assert.equal(photos.size, 2);
  assert.equal((await upload(fileNames)).data.duplicate, true);
  assert.equal((await submit(await review(ids, { kind: "removeImages" }))).data.count, 2);
  assert.equal((await item(a.id)).imageUrl, null);
  assert.equal((await files()).length, before.length + 2);
});

test("an order or pending delivery added after review blocks archive and disabling tracking", async () => {
  const a = await create({ stock: 5, hasStockTracking: true });
  const b = await create();
  const archive = await review([a.id, b.id], { kind: "archive" });
  const supplier = await prisma.supplier.create({
    data: { name: "Test supplier", nameKey: randomUUID() },
  });
  const order = await prisma.order.create({
    data: {
      orderNumber: randomUUID(),
      orderType: "TAKEAWAY",
      subtotal: 1,
      grandTotal: 1,
      items: { create: { menuItemId: a.id, quantity: 1, unitPrice: 1, lineTotal: 1 } },
    },
  });
  try {
    assert.equal((await submit(archive)).status, 409);
    assert.equal((await review([a.id], { kind: "untrack" })).preview, null);
    await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
    const purchase = await prisma.purchaseOrder.create({
      data: {
        supplierId: supplier.id,
        reference: randomUUID(),
        supplierName: supplier.name,
        actorId,
        lines: {
          create: {
            menuItemId: a.id,
            sku: a.sku,
            itemName: a.nameEn,
            quantity: 4,
            received: 2,
            unitCost: 1,
          },
        },
      },
    });
    assert.equal((await review([a.id], { kind: "untrack" })).preview, null);
    assert.equal((await submit(archive)).status, 409);
    assert.equal((await item(b.id)).isActive, true);
    assert.equal((await api("menu/" + a.id, { sku: randomUUID() }, admin, "PATCH")).status, 409);
    assert.equal(
      (await api("menu/" + a.id, { hasStockTracking: false }, admin, "PATCH")).status,
      409,
    );
    assert.equal((await api("menu/" + a.id, undefined, admin, "DELETE")).status, 409);
    assert.equal((await item(a.id)).stock, 5);
    await prisma.purchaseOrder.update({
      where: { id: purchase.id },
      data: { closedAt: new Date() },
    });
    assert.ok((await review([a.id], { kind: "untrack" })).preview);
  } finally {
    await prisma.purchaseOrder.deleteMany({ where: { supplierId: supplier.id } });
    await prisma.supplier.delete({ where: { id: supplier.id } });
    await prisma.order.delete({ where: { id: order.id } });
  }
});

test("a full price batch updates exactly 500 distinct products once", async () => {
  const ids = Array.from({ length: 500 }, () => randomUUID());
  await prisma.menuItem.createMany({
    data: ids.map((id) => ({ id, categoryId, ...names, price: 20 })),
  });
  const rows = await prisma.menuItem.findMany({
    where: { id: { in: ids } },
    select: { id: true, updatedAt: true },
  });
  const input = { items: rows, action: raise };
  const reviewed = await preview(input);
  assert.equal(reviewed.data.changed, 500);
  const result = await apply({ input, preview: reviewed.data.preview });
  assert.equal(result.status, 200, result.message);
  assert.equal(result.data.count, 500);
  assert.equal(await prisma.menuItem.count({ where: { id: { in: ids }, price: 21 } }), 500);
});

test("internal barcode review fills only missing values, preserves leading zeros and cannot be replayed twice", async () => {
  const coded = await create({ barcode: "000" + randomUUID().toUpperCase() });
  const first = await create({ sku: null, stock: 3, hasStockTracking: true });
  const second = await create({
    productCode: randomUUID(),
    variantSize: "42",
    hasStockTracking: true,
    stock: 0,
    isAvailable: false,
  });
  const ids = [first.id, second.id, coded.id];
  const action = { kind: "barcodes" };
  const ready = await review(ids, action);
  assert.equal(ready.changed, 2);
  const codes = ready.rows.map((r: any) => r.after);
  assert.equal(new Set(codes).size, 3);
  assert.equal(codes[2], coded.barcode);
  assert.match(codes[0], /^P[0-9]{10}$/);
  assert.match(codes[1], /^P[0-9]{10}$/);
  assert.equal((await item(first.id)).barcode, null);
  assert.equal((await submit(ready, other)).status, 409);
  const results = await Promise.all([submit(ready), submit(ready)]);
  assert.deepEqual(results.map((r) => r.data.duplicate).sort(), [false, true]);
  const saved = await Promise.all(ids.map(item));
  assert.deepEqual(
    saved.map((p) => p.barcode),
    codes,
  );
  assert.equal(saved[0].sku, null);
  assert.equal(saved[0].stock, 3);
  assert.equal(saved[1].isAvailable, false);
  assert.equal(saved[2].updatedAt.toISOString(), coded.updatedAt.toISOString());
  assert.equal((await review(ids, action)).preview, null);
  assert.equal(
    await prisma.auditEvent.count({
      where: { entityId: ready.preview.id, action: "BARCODES_GENERATED" },
    }),
    1,
  );
  assert.equal(await prisma.productMovement.count({ where: { reference: ready.preview.id } }), 0);
});
test("barcode assignment rechecks SKU and archived barcode collisions under the catalog lock", async () => {
  const a = await create(),
    b = await create();
  const ids = [a.id, b.id];
  const action = { kind: "barcodes" };
  const ready = await review(ids, action);
  const [left, right] = ready.rows.map((r: any) => r.after);
  await create({ sku: left });
  await create({ barcode: right, isActive: false });
  assert.equal((await submit(ready)).status, 409);
  assert.equal((await item(a.id)).barcode, null);
  assert.equal((await item(b.id)).barcode, null);
  const fresh = await review(ids, action);
  for (const row of fresh.rows) assert.ok(![left, right].includes(row.after));
  const otherReview = await review(ids, action, other);
  const results = await Promise.all([submit(fresh), submit(otherReview, other)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const archived = await create({ isActive: false });
  assert.equal(
    (await preview({ items: [{ id: archived.id, updatedAt: archived.updatedAt }], action })).status,
    409,
  );
  assert.equal(
    (
      await preview({
        items: [{ id: a.id, updatedAt: a.updatedAt }],
        action: { kind: "barcodes", barcode: "CUSTOM" },
      })
    ).status,
    400,
  );
});

test("single-product edits cannot drop an open sale's inventory or change its SKU before cancellation", async () => {
  const product = await create({ stock: 3, hasStockTracking: true, sendToKitchen: false });
  const sale = await api(
    "orders/manual",
    {
      orderType: "TAKEAWAY",
      customerName: "Test",
      items: [{ menuItemId: product.id, quantity: 2 }],
    },
    waiter,
  );
  assert.equal(sale.status, 201, sale.message);
  const path = "menu/" + product.id;
  const patch = (data: unknown) => api(path, data, admin, "PATCH");
  try {
    assert.equal((await patch({ nameEn: "Edited", sku: product.sku })).status, 200);
    const attempts = [
      await patch({ hasStockTracking: false }),
      await api("menu/" + product.id.toUpperCase(), { sku: randomUUID() }, admin, "PATCH"),
      await api(path, undefined, admin, "DELETE"),
    ];
    assert.deepEqual(
      attempts.map((result) => result.status),
      [409, 409, 409],
    );
    assert.equal((await item(product.id)).stock, 1);
    await prisma.order.update({ where: { id: sale.data.id }, data: { status: "COMPLETED" } });
    assert.equal((await review([product.id], { kind: "untrack" })).preview, null);
    assert.equal((await patch({ hasStockTracking: false })).status, 409);
    assert.equal((await api("orders/" + sale.data.id + "/cancel", {}, admin, "PATCH")).status, 200);
    assert.equal((await item(product.id)).stock, 3);
    assert.equal((await patch({ hasStockTracking: false })).status, 200);
    assert.equal((await api(path, undefined, admin, "DELETE")).status, 200);
  } finally {
    await prisma.order.deleteMany({ where: { id: sale.data.id } });
  }
});

test("daily deletion preserves the linked option and stock ledger when historical records exist", async () => {
  const daily = await create({ isDailyItem: true, hasStockTracking: true, stock: 3 });
  const group = await prisma.modifierGroup.create({
    data: { ...names, options: { create: { ...names, linkedMenuItemId: daily.id } } },
  });
  try {
    await api("menu/" + daily.id, { expectedStock: 3, stock: 4 }, admin, "PATCH");
    const history = () => prisma.productMovement.count({ where: { menuItemId: daily.id } });
    assert.equal(await history(), 1);
    const blocked = await api("menu/" + daily.id, undefined, admin, "DELETE");
    assert.equal(blocked.status, 409, blocked.message);
    assert.equal(await history(), 1);
    assert.ok(await prisma.modifierOption.findUnique({ where: { linkedMenuItemId: daily.id } }));
    const unused = await create({ isDailyItem: true });
    await prisma.modifierOption.create({
      data: { ...names, modifierGroupId: group.id, linkedMenuItemId: unused.id },
    });
    assert.equal((await api("menu/" + unused.id, undefined, admin, "DELETE")).status, 200);
    assert.equal(await prisma.modifierOption.count({ where: { linkedMenuItemId: unused.id } }), 0);
    assert.equal(await prisma.menuItem.count({ where: { id: unused.id } }), 0);
  } finally {
    await prisma.modifierGroup.delete({ where: { id: group.id } });
  }
});
