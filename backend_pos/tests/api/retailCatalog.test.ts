import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";
import {
  addSampleCatalog,
  isUnconfiguredDemoProfile,
  sampleCatalog,
  sampleImages,
  sampleProfile,
} from "../../prisma/demo/samples";
import * as socket from "../../src/socket";
import { getSummary } from "../../src/services/report.service";

const categoryId = randomUUID(),
  actorId = randomUUID(),
  productCode = randomUUID();
const supplierIds: string[] = [];
let server: TestServer;
before(async () => {
  assertSafeTestDatabase();
  server = await startTestServer();
  await prisma.category.create({
    data: { id: categoryId, nameEn: categoryId, nameMy: "Test", nameTh: "Test" },
  });
});
after(async () => {
  assertSafeTestDatabase();
  const orders = await prisma.order.findMany({
    where: { items: { some: { menuItem: { categoryId } } } },
    select: { id: true },
  });
  const orderId = { in: orders.map((o) => o.id) };
  await prisma.productReceipt.deleteMany({ where: { actorId } });
  await prisma.purchaseOrder.deleteMany({ where: { actorId } });
  await prisma.supplier.deleteMany({ where: { id: { in: supplierIds } } });
  await prisma.auditEvent.deleteMany({ where: { actorId } });
  await prisma.retailReturn.deleteMany({ where: { actorId } });
  await prisma.orderIdempotencyKey.deleteMany({ where: { orderId } });
  await prisma.order.deleteMany({ where: { id: orderId } });
  await prisma.menuItem.deleteMany({ where: { categoryId } });
  await prisma.category.deleteMany({ where: { id: categoryId } });
  await server?.close();
  await prisma.$disconnect();
});
async function request(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  role: "ADMIN" | "WAITER" = "ADMIN",
) {
  const response = await fetch(server.baseUrl + "/api/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + signToken({ sub: actorId, role }),
    },
    body: JSON.stringify(body),
  });
  const json = response.headers.get("content-type")?.includes("application/json")
    ? ((await response.json()) as any)
    : {};
  return { status: response.status, data: json.data, message: json.message };
}
test("sample catalogs stay out of normal deployments and repeat imports preserve edits", async () => {
  assert.equal((await request("demo/catalogs")).status, 404);
  for (const image of sampleImages) assert(existsSync("prisma/demo/assets/" + image));
  const rollback = new Error("test rollback");
  await assert.rejects(
    prisma.$transaction(async (tx) => {
      const defaults = await tx.shopSettings.create({ data: { id: randomUUID() } });
      const profile = { ...defaults, id: "shop" };
      assert(isUnconfiguredDemoProfile(profile));
      assert(!isUnconfiguredDemoProfile(defaults));
      assert(!isUnconfiguredDemoProfile({ ...profile, name: "Edited" }));
      assert(!isUnconfiguredDemoProfile({ ...profile, automaticKitchen: false }));
      assert(!isUnconfiguredDemoProfile({ ...profile, orderingVersion: 1 }));
      for (const key of sampleCatalog.options) {
        const preset = sampleProfile(key);
        assert.equal(preset.tableOrdering, key === "cafe");
        assert.equal(preset.automaticKitchen, key === "cafe");
        assert.equal(preset.printReceiptByDefault, key === "cafe");
        assert.equal(preset.defaultOrderType, key === "cafe" ? "DINE_IN" : "TAKEAWAY");
        const before = await tx.menuItem.findMany({ select: { id: true } });
        const first = await addSampleCatalog(tx, key, actorId);
        assert(first.created > 0);
        const item = await tx.menuItem.findFirstOrThrow({
          where: { id: { notIn: before.map((row) => row.id) }, sku: { startsWith: "DEMO-" } },
        });
        await tx.menuItem.update({ where: { id: item.id }, data: { stock: 0, nameEn: "Edited" } });
        assert.deepEqual(await addSampleCatalog(tx, key), { created: 0, skipped: first.created });
        const saved = await tx.menuItem.findUniqueOrThrow({ where: { id: item.id } });
        assert.equal(saved.stock, 0);
        assert.equal(saved.nameEn, "Edited");
        const history = await tx.productMovement.findMany({ where: { menuItemId: item.id } });
        assert.equal(history.length, 1);
        assert.equal(history[0]!.kind, "OPENING");
        assert.equal(history[0]!.after, item.stock);
        assert.equal(history[0]!.itemName, item.nameEn);
        assert.equal(history[0]!.actorId, actorId);
      }
      throw rollback;
    }),
    (e) => e === rollback,
  );
});
test("variant sale, stale stock edits, refund race and equal-price exchange", async () => {
  const variant = (size: string) => ({
    categoryId,
    productCode,
    nameEn: "Runner",
    nameMy: "Runner",
    nameTh: "Runner",
    variantSize: size,
    variantColor: "Blue",
    sku: productCode + "-" + size,
    barcode: "00" + productCode + size,
    price: 80,
    hasStockTracking: true,
    initialStock: 12,
    stock: 3,
    sendToKitchen: false,
  });
  const first = await request("menu", variant("38"));
  assert.equal(first.status, 201, first.message);
  const source = first.data;
  assert.equal(source.nameEn, "Runner · Blue / 38");
  assert(source.barcode.startsWith("00"));
  const second = await request("menu", variant("39"));
  assert.equal(second.status, 201, second.message);
  assert.equal((await request("menu", { ...variant("40"), barcode: source.sku })).status, 409);
  assert.equal(
    (await request("menu", { ...variant("40"), variantSize: "38", variantColor: "blue" })).status,
    409,
  );
  assert.equal((await request("menu", { ...variant("41"), sku: null })).status, 400);
  const sale = await request("orders/manual", {
    orderType: "TAKEAWAY",
    customerName: "Test",
    items: [{ menuItemId: source.id, quantity: 2 }],
  });
  assert.equal(sale.status, 201, sale.message);
  const orderId = sale.data.id;
  const line = await prisma.orderItem.findFirstOrThrow({ where: { orderId } });
  assert.equal(line.soldSku, source.sku);
  assert.equal(await prisma.printJob.count({ where: { orderId } }), 0);
  const path = "menu/" + source.id;
  assert.equal((await request(path, { stock: 4, expectedStock: 3 }, "PATCH")).status, 409);
  const edit = await request(path, { nameEn: "New Runner" }, "PATCH");
  assert.equal(edit.data.stock, 1);
  assert.equal(edit.data.initialStock, 12);
  const url = "orders/" + orderId + "/returns";
  const refund = {
    itemId: line.id,
    expectedReturned: 0,
    quantity: 1,
    restock: false,
    replacementSku: null,
  };
  assert.equal((await request(url, refund)).status, 409);
  const paid = await request(
    "payments/confirm",
    { orderIds: [orderId], paymentMethod: "CASH", receivedAmount: 160, expectedTotal: 160 },
    "PATCH",
  );
  assert.equal(paid.status, 200, paid.message);
  assert.equal((await request(url, refund, "POST", "WAITER")).status, 403);
  assert.equal((await request(url, { ...refund, replacementSku: source.sku })).status, 409);
  const range = {
    start: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    end: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  };
  const previous = await getSummary(range);
  const category = "categories/" + categoryId;
  assert.equal((await request(category, { isActive: false }, "PATCH", "WAITER")).status, 403);
  assert.equal((await request(category, undefined, "DELETE")).status, 200);
  try {
    const result = await Promise.all([request(url, refund), request(url, refund)]);
    assert.deepEqual(result.map((r) => r.status).sort(), [201, 409]);
    const blocked = await request(url, {
      ...refund,
      expectedReturned: 1,
      restock: true,
      replacementSku: second.data.sku,
    });
    assert.equal(blocked.status, 409, blocked.message);
    for (const [id, stock] of [
      [source.id, 1],
      [second.data.id, 3],
    ])
      assert.equal((await prisma.menuItem.findUniqueOrThrow({ where: { id } })).stock, stock);
  } finally {
    assert.equal((await request(category, { isActive: true }, "PATCH")).status, 200);
  }
  const exchange = await request(url, {
    ...refund,
    expectedReturned: 1,
    restock: true,
    replacementSku: second.data.sku,
  });
  assert.equal(exchange.status, 201, exchange.message);
  assert.equal(Number(exchange.data.refund), 0);
  assert.equal((await request(url, { ...refund, expectedReturned: 2 })).status, 409);
  const summary = await getSummary(range);
  assert.equal(summary.refunds, previous.refunds + 80);
  assert.equal(summary.net_sales, previous.net_sales - 80);
  for (const id of [source.id, second.data.id])
    assert.equal((await prisma.menuItem.findUniqueOrThrow({ where: { id } })).stock, 2);
  const details = await request("orders/" + orderId);
  assert.equal(details.data.items[0].returns.length, 2);
});

test("mixed sales send only prepared lines to the kitchen and sold-out stock cannot be re-enabled", async () => {
  const item = { categoryId, nameEn: "Counter item", price: 5, hasStockTracking: true, stock: 1 };
  const retail = await request("menu", { ...item, sku: randomUUID(), sendToKitchen: false });
  const food = await request("menu", { ...item, nameEn: "Tea" });
  const sale = await request("orders/manual", {
    orderType: "TAKEAWAY",
    customerName: "Walk-in",
    items: [retail, food].map(({ data }) => ({ menuItemId: data.id, quantity: 1 })),
  });
  assert.equal(sale.status, 201, sale.message);
  const job = await prisma.printJob.findFirstOrThrow({
    where: { orderId: sale.data.id, printType: "KITCHEN" },
  });
  assert.deepEqual(
    (job.payload as { items: Array<{ menuItemId: string }> }).items.map((i) => i.menuItemId),
    [food.data.id],
  );
  const path = "menu/" + retail.data.id;
  assert.equal((await request(path + "/availability", { isAvailable: true }, "PATCH")).status, 409);
  assert.equal(
    (await request(path + "/stock", { stock: 4, expectedStock: 0 }, "PATCH")).data.isAvailable,
    true,
  );
  assert.equal((await request(path + "/restock", {}, "PATCH")).data.stock, 4);
});

test("only committed manual changes appear in the admin stock history", async () => {
  const item = await request("menu", {
    categoryId,
    nameEn: "Bag",
    price: 20,
    stock: 3,
    initialStock: 6,
    hasStockTracking: true,
  });
  const path = "menu/" + item.data.id;
  assert.equal((await request(path, { stock: 1, expectedStock: 3 }, "PATCH")).status, 200);
  assert.equal((await request(path, { stock: 2, expectedStock: 3 }, "PATCH")).status, 409);
  assert.equal(
    (await request(path + "/stock", { stock: 0, expectedStock: 1 }, "PATCH")).status,
    200,
  );
  assert.equal((await request(path + "/restock", {}, "PATCH")).status, 200);
  await request(path + "/restock", {}, "PATCH");
  await request(path, { price: 22 }, "PATCH");
  const history = (await request(path + "/details")).data.stockHistory;
  assert.deepEqual(
    history.map((row: any) => [row.action, row.before, row.after]),
    [
      ["RESTOCKED", 0, 6],
      ["STOCK_ADJUSTED", 1, 0],
      ["STOCK_ADJUSTED", 3, 1],
    ],
  );
  assert.equal(
    await prisma.auditEvent.count({
      where: { entityType: "MenuItem", entityId: item.data.id, actorId },
    }),
    3,
  );
  assert.equal((await request(path + "/details", undefined, "GET", "WAITER")).status, 403);
  assert.equal((await request(path)).data.stockHistory, undefined);
});

test("deliveries add to live stock once per reference and variant", async () => {
  const base = {
    categoryId,
    nameEn: "Delivery item",
    price: 100,
    stock: 0,
    initialStock: 2,
    hasStockTracking: true,
    sendToKitchen: false,
  };
  const first = (await request("menu", { ...base, sku: randomUUID() })).data;
  const second = (
    await request("menu", { ...base, sku: randomUUID(), stock: 2, isAvailable: false })
  ).data;
  const url = "menu/" + first.id + "/receipts";
  const delivery = { reference: " inv-123 ", quantity: 5, sku: first.sku };
  assert.equal((await request(url, delivery, "POST", "WAITER")).status, 403);
  for (const quantity of [0, -1, 1.2])
    assert.equal((await request(url, { ...delivery, quantity })).status, 400);
  assert.equal((await request(url, { ...delivery, sku: second.sku })).status, 409);
  const pair = await Promise.all([
    request(url, delivery),
    request(url, { ...delivery, reference: "INV-123" }),
  ]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 201]);
  for (const r of pair) {
    assert.equal(r.data.item.stock, 5);
    assert.equal(r.data.item.initialStock, 2);
    assert.equal(r.data.item.isAvailable, true);
  }
  assert.equal((await request(url, { ...delivery, quantity: 8 })).status, 409);
  const other = await request("menu/" + second.id + "/receipts", { ...delivery, sku: second.sku });
  assert.equal(other.data.item.stock, 7);
  assert.equal(other.data.item.isAvailable, false);
  const sale = await request("orders/manual", {
    orderType: "TAKEAWAY",
    customerName: "Walk-in",
    items: [{ menuItemId: first.id, quantity: 2 }],
  });
  assert.equal(sale.status, 201);
  assert.equal((await request(url, delivery)).data.item.stock, 3);
  assert.equal((await request(url, { ...delivery, reference: "INV-124" })).data.item.stock, 8);
  assert.equal(
    (await request(url, { ...delivery, reference: "OVER", quantity: 2147483647 })).status,
    400,
  );
  const history = (await request("menu/" + first.id + "/details")).data.stockHistory;
  assert.deepEqual(
    history.map((x: any) => [x.action, x.reference, x.before, x.after]),
    [
      ["STOCK_RECEIVED", "INV-124", 3, 8],
      ["STOCK_RECEIVED", "INV-123", 0, 5],
    ],
  );
});

test("supplier edits preserve receipt names, costs and duplicate protection", async () => {
  const name = "Source " + randomUUID();
  assert.equal((await request("suppliers", undefined, "GET", "WAITER")).status, 403);
  assert.equal((await request("suppliers/receipts", undefined, "GET", "WAITER")).status, 403);
  assert.equal((await request("suppliers", { name, email: "invalid" })).status, 400);
  const created = await request("suppliers", { name, phone: "012345" });
  assert.equal(created.status, 201);
  const supplier = created.data;
  supplierIds.push(supplier.id);
  assert.equal((await request("suppliers", { name: "  " + name.toUpperCase() + " " })).status, 409);
  const item = (
    await request("menu", {
      categoryId,
      nameEn: "Shoes",
      price: 30,
      stock: 0,
      hasStockTracking: true,
      sendToKitchen: false,
    })
  ).data;
  const url = "menu/" + item.id + "/receipts";
  const delivery = {
    reference: "ABC",
    quantity: 3,
    sku: null,
    supplierId: supplier.id,
    unitCost: 10.15,
  };
  for (const unitCost of [-1, 0.001])
    assert.equal((await request(url, { ...delivery, unitCost })).status, 400);
  assert.equal((await request(url, delivery)).status, 201);
  for (const change of [{ unitCost: null }, { unitCost: 12 }, { supplierId: null }])
    assert.equal((await request(url, { ...delivery, ...change })).status, 409);
  const edit = {
    name: name + " Updated",
    isActive: false,
    version: supplier.version,
    phone: null,
    email: null,
  };
  const path = "suppliers/" + supplier.id;
  assert.equal((await request(path, edit, "PATCH", "WAITER")).status, 403);
  assert.equal((await request(path, edit, "PATCH")).status, 200);
  assert.equal((await request(path, edit, "PATCH")).status, 409);
  assert.equal((await request(url, delivery)).status, 200);
  assert.equal((await request(url, { ...delivery, reference: "NEXT" })).status, 409);
  assert.equal((await request(path, { ...edit, isActive: true, version: 2 }, "PATCH")).status, 200);
  assert.equal((await request(url, { ...delivery, reference: "NEXT", unitCost: 0 })).status, 201);
  const history = await request("suppliers/receipts?supplierId=" + supplier.id);
  assert.deepEqual(
    history.data.receipts.map((r: any) => [r.reference, r.supplierName, r.totalCost]),
    [
      ["NEXT", edit.name, "0.00"],
      ["ABC", name, "30.45"],
    ],
  );
  const publicItem = (await request("menu/" + item.id)).data;
  assert.equal(publicItem.stock, 6);
  assert.equal(publicItem.productReceipts, undefined);
  assert.equal(publicItem.unitCost, undefined);
});

test("legacy stock receipts cannot be duplicated after the supplier migration", async () => {
  const item = (
    await request("menu", {
      categoryId,
      nameEn: "Old",
      price: 10,
      stock: 4,
      hasStockTracking: true,
    })
  ).data;
  const delivery = { reference: "OLD", quantity: 4, sku: null };
  await prisma.auditEvent.create({
    data: {
      entityType: "MenuItem",
      entityId: item.id,
      actorId,
      action: "STOCK_RECEIVED",
      details: { ...delivery, before: 0, after: 4 },
    },
  });
  const url = "menu/" + item.id + "/receipts";
  assert.equal((await request(url, delivery)).data.duplicate, true);
  assert.equal((await request(url, { ...delivery, unitCost: 0 })).status, 409);
  assert.equal(await prisma.productReceipt.count({ where: { menuItemId: item.id } }), 0);
});

test("purchase orders receive partial lines once, close balances and snapshot retail costs", async () => {
  const supplier = (await request("suppliers", { name: randomUUID() })).data;
  supplierIds.push(supplier.id);
  const base = {
    categoryId,
    nameEn: "Boot",
    price: 50,
    stock: 0,
    hasStockTracking: true,
    sendToKitchen: false,
    productCode: randomUUID(),
  };
  const variants = await Promise.all(
    ["30", "31"].map(
      async (variantSize) =>
        (await request("menu", { ...base, sku: randomUUID(), variantSize })).data,
    ),
  );
  const lines = variants.map((item, index) => ({
    menuItemId: item.id,
    sku: item.sku,
    quantity: 5,
    unitCost: index ? 15 : 12.25,
  }));
  const order = { supplierId: supplier.id, reference: randomUUID(), lines };
  const path = "purchase-orders";
  assert.equal((await request(path, order, "POST", "WAITER")).status, 403);
  assert.equal((await request(path, { ...order, lines: [lines[0], lines[0]] })).status, 400);
  const opened = await request(path, order);
  assert.equal(opened.status, 201, opened.message);
  assert.equal(opened.data.total, "136.25");
  assert.equal(opened.data.status, "OPEN");
  assert.equal((await request(path, order)).status, 409);
  const [a, b] = opened.data.lines;
  const incoming = async (id: string) => {
    const rows = (await request("product-stock")).data;
    const item = rows.find((row: { id: string }) => row.id === id);
    assert.equal(item.purchaseLines, undefined);
    return item.onOrder;
  };
  assert.equal(await incoming(a.menuItemId), 5);
  const receipt = (id: string) => path + "/lines/" + id + "/receipts";
  const shipment = { quantity: 3, reference: "D1", expectedReceived: 0 };
  assert.equal((await request(receipt(a.id), shipment, "POST", "WAITER")).status, 403);
  const attempts = await Promise.all([
    request(receipt(a.id), shipment),
    request(receipt(a.id), shipment),
  ]);
  assert.deepEqual(attempts.map((a) => a.status).sort(), [200, 201]);
  assert.equal(await incoming(a.menuItemId), 2);
  const next = { ...shipment, reference: "D2", quantity: 2 };
  assert.equal((await request(receipt(a.id), next)).status, 409);
  assert.equal(
    (await request(receipt(a.id), { ...next, quantity: 3, expectedReceived: 3 })).status,
    409,
  );
  assert.equal((await request(receipt(a.id), { ...next, expectedReceived: 3 })).data.item.stock, 5);
  assert.equal((await request(receipt(b.id), shipment)).status, 201);
  const partial = (await request(path)).data.orders.find((row: any) => row.id === opened.data.id);
  assert.equal(partial.status, "PARTIAL");
  assert.equal(await incoming(a.menuItemId), 0);
  assert.equal(await incoming(b.menuItemId), 2);
  const close = path + "/" + opened.data.id + "/close";
  assert.equal((await request(close, { expectedReceived: 0 })).status, 409);
  assert.equal((await request(close, { expectedReceived: 8 })).data.status, "CLOSED");
  assert.equal(await incoming(b.menuItemId), 0);
  assert.equal((await request(receipt(b.id), { ...next, expectedReceived: 3 })).status, 409);
  assert.equal((await request(receipt(b.id), shipment)).status, 200);
  assert.equal(
    (
      await request("menu/" + a.menuItemId + "/receipts", {
        ...shipment,
        supplierId: supplier.id,
        sku: a.sku,
        unitCost: 12.25,
        expectedReceived: undefined,
      })
    ).status,
    409,
  );
  const range = {
    start: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    end: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  };
  const prior = (await getSummary(range)).retail?.knownCost ?? 0;
  const sale = (
    await request("orders/manual", {
      orderType: "TAKEAWAY",
      customerName: "Walk-in",
      items: [{ menuItemId: a.menuItemId, quantity: 2 }],
    })
  ).data;
  assert.equal(sale.items[0].retailCost, undefined);
  assert.equal(
    (
      await request("menu/" + a.menuItemId + "/receipts", {
        sku: a.sku,
        quantity: 1,
        reference: "D3",
        unitCost: 30,
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await request(
        "payments/confirm",
        { orderIds: [sale.id], paymentMethod: "CASH", receivedAmount: 100, expectedTotal: 100 },
        "PATCH",
      )
    ).status,
    200,
  );
  assert.equal((await getSummary(range)).retail!.knownCost, prior + 24.5);
  const adjust = {
    itemId: sale.items[0].id,
    quantity: 1,
    expectedReturned: 0,
    restock: true,
    replacementSku: b.sku,
  };
  assert.equal((await request("orders/" + sale.id + "/returns", adjust)).status, 201);
  assert.equal((await getSummary(range)).retail!.knownCost, prior + 27.25);
  assert.equal(
    (
      await request("orders/" + sale.id + "/returns", {
        ...adjust,
        expectedReturned: 1,
        replacementSku: null,
      })
    ).status,
    201,
  );
  assert.equal((await getSummary(range)).retail!.knownCost, prior + 15);
  const receiptPath = "print-jobs/receipts/" + sale.id;
  const docs = (await request(receiptPath)).data.documents;
  assert.equal(docs.length, 2, "exchange has no refund receipt");
  assert.equal(docs[1].kind, "retail");
  assert.equal(docs[1].amount, 5000);
  assert.equal((await request(receiptPath, undefined, "GET", "WAITER")).data.documents.length, 1);
  const body = {
    documentId: docs[1].id,
    previousJobId: null,
    confirmed: true,
    paperSize: "80mm",
    receiptLanguage: "MM",
  };
  assert.equal((await request(receiptPath, body, "POST", "WAITER")).status, 403);
  const copy = await request(receiptPath, body);
  assert.equal(copy.status, 201);
  assert.equal((await request(receiptPath, body)).data.id, copy.data.id);
  const queued = await prisma.printJob.findUniqueOrThrow({ where: { id: copy.data.id } });
  assert.equal((queued.payload as any).refundReceipt.amount, 5000);
  assert.equal((queued.payload as any).orders, undefined);
  const full = (await request(path, { ...order, reference: randomUUID(), lines: [lines[0]] })).data;
  assert.equal(
    (await request(receipt(full.lines[0].id), { ...shipment, reference: "FULL", quantity: 5 }))
      .status,
    201,
  );
  assert.equal(
    (await request(path)).data.orders.find((row: any) => row.id === full.id).status,
    "RECEIVED",
  );
  assert.equal(
    (await request(path + "/" + full.id + "/close", { expectedReceived: 5 })).status,
    409,
  );
});

test("latest blank costs stay unknown and explicit zero costs are valid", async () => {
  const item = (
    await request("menu", {
      categoryId,
      nameEn: "Cost test",
      sku: randomUUID(),
      price: 10,
      stock: 0,
      hasStockTracking: true,
      sendToKitchen: false,
    })
  ).data;
  const range = {
    start: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    end: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  };
  const prior = (await getSummary(range)).retail;
  const receive = async (unitCost: number | null) => {
    assert.equal(
      (
        await request("menu/" + item.id + "/receipts", {
          reference: randomUUID(),
          sku: item.sku,
          quantity: 1,
          unitCost,
        })
      ).status,
      201,
    );
  };
  await receive(5);
  for (const unitCost of [null, 0]) {
    await receive(unitCost);
    const sale = (
      await request("orders/manual", {
        orderType: "TAKEAWAY",
        customerName: "Cost test",
        items: [{ menuItemId: item.id, quantity: 1 }],
      })
    ).data;
    const snapshot = await prisma.retailSaleCost.findUniqueOrThrow({
      where: { orderItemId: sale.items[0].id },
    });
    assert.equal(snapshot.unitCost?.toNumber() ?? null, unitCost);
    assert.equal(
      (
        await request(
          "payments/confirm",
          { orderIds: [sale.id], paymentMethod: "CASH", receivedAmount: 10, expectedTotal: 10 },
          "PATCH",
        )
      ).status,
      200,
    );
  }
  const summary = (await getSummary(range)).retail!;
  assert.equal(summary.knownCost, prior?.knownCost ?? 0);
  assert.equal(summary.unknownUnits, (prior?.unknownUnits ?? 0) + 1);
  assert.equal(summary.estimatedGrossProfit, null);
});

test("discounted partial retail returns refund the exact amount collected", async (t) => {
  t.mock.method(socket, "emitMenuUpdated", () => {});
  const updates = t.mock.method(socket, "emitOrderUpdated", () => {});
  const product = await request("menu", {
    categoryId,
    nameEn: "Returns fixture",
    price: 10,
    sku: randomUUID(),
    hasStockTracking: true,
    stock: 3,
    sendToKitchen: false,
  });
  assert.equal(product.status, 201, product.message);
  const sale = await request("orders/manual", {
    orderType: "TAKEAWAY",
    customerName: "Test",
    items: [{ menuItemId: product.data.id, quantity: 3 }],
  });
  const id = sale.data.id;
  const review = (await request("payments/" + id + "/review")).data;
  const line = review.orders[0].items[0];
  const adjust = await request(
    "payments/" + id + "/discount",
    {
      version: review.discountVersion,
      itemId: line.id,
      adjustment: { kind: "CUSTOM", reason: "Offer", rule: { kind: "FIXED", value: 1 } },
    },
    "PATCH",
  );
  assert.equal(adjust.status, 200, adjust.message);
  const range = {
    start: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    end: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  };
  const previous = await getSummary(range);
  assert.equal(
    (
      await request(
        "payments/confirm",
        { orderIds: [id], paymentMethod: "CASH", receivedAmount: 30, expectedTotal: 29 },
        "PATCH",
      )
    ).status,
    200,
  );
  const summary = await getSummary(range);
  assert.equal(summary.discounts, previous.discounts + 1);
  const refunds = [];
  for (let n = 0; n < 3; n++) {
    const r = await request("orders/" + id + "/returns", {
      itemId: line.id,
      expectedReturned: n,
      quantity: 1,
      restock: false,
      replacementSku: null,
    });
    assert.equal(r.status, 201, r.message);
    refunds.push(Number(r.data.refund));
    const event = updates.mock.calls.at(-1)?.arguments[0] as {
      items?: { id: string; returns: unknown[] }[];
    };
    assert.equal(event.items?.find((row) => row.id === line.id)?.returns.length, n + 1);
    assert.doesNotMatch(JSON.stringify(event), /replacementCost|retailCost/);
  }
  assert.deepEqual(refunds, [9.67, 9.66, 9.67]);
});

test("waiter catalog excludes archived categories while admin planning keeps products", async () => {
  const { data: item } = await request("menu", { categoryId, nameEn: "Display sample", price: 10 });
  const path = "categories/" + categoryId;
  const visible = async (url: string, role: "WAITER" | "ADMIN" = "WAITER") => {
    const result = await request(url, undefined, "GET", role);
    assert.equal(result.status, 200, result.message);
    return result.data.some((row: { id: string }) => row.id === item.id);
  };
  assert(await visible("menu"));
  assert.equal((await request("menu/admin", undefined, "GET", "WAITER")).status, 403);
  try {
    for (const patch of [{ scheduledOnly: true }, { scheduledOnly: false, isActive: false }]) {
      assert.equal((await request(path, patch, "PATCH")).status, 200);
      assert.equal(await visible("menu"), false);
      assert.equal(await visible("menu/category/" + categoryId), false);
      assert.equal((await request("menu/" + item.id)).status, 404);
      assert(await visible("menu/admin", "ADMIN"));
    }
  } finally {
    await request(path, { isActive: true, scheduledOnly: false }, "PATCH");
  }
});
