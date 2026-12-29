import { randomUUID } from "node:crypto";
import {
  comparisonPeriod,
  getReportInsights,
  insightPeriod,
} from "../../src/services/reportInsights.service";
import { getDishAdjustments } from "../../src/services/dishAdjustment.service";
import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../../src/config/prisma";
import {
  getSummary,
  getStaffConsumption,
  getDailyUsage,
  getIngredientUsageSummary,
  getDailySalesBreakdown,
  getHourlySales,
  getSalesTrend,
  getTopItems,
} from "../../src/services/report.service";
import { assertSafeTestDatabase } from "../helpers/testDatabase";

const hasSafeTestDatabase =
  process.env.NODE_ENV === "test" && /test/i.test(process.env.DATABASE_URL ?? "");
const databaseTest = hasSafeTestDatabase ? test : test.skip;

const REPORT_PREFIX = "Report Service Test";

const clearReportFixtures = async () => {
  assertSafeTestDatabase();
  await prisma.orderItemModifier.deleteMany({
    where: {
      orderItem: {
        OR: [
          { menuItem: { nameEn: { startsWith: REPORT_PREFIX } } },
          { order: { orderNumber: { startsWith: "REPORT-SERVICE-TEST-" } } },
        ],
      },
    },
  });
  await prisma.orderItemAddOn.deleteMany({
    where: {
      orderItem: {
        OR: [
          { menuItem: { nameEn: { startsWith: REPORT_PREFIX } } },
          { order: { orderNumber: { startsWith: "REPORT-SERVICE-TEST-" } } },
        ],
      },
    },
  });
  await prisma.orderItem.deleteMany({
    where: {
      OR: [
        { menuItem: { nameEn: { startsWith: REPORT_PREFIX } } },
        { order: { orderNumber: { startsWith: "REPORT-SERVICE-TEST-" } } },
      ],
    },
  });
  await prisma.order.deleteMany({
    where: { orderNumber: { startsWith: "REPORT-SERVICE-TEST-" } },
  });
  await prisma.menuItem.deleteMany({
    where: { nameEn: { startsWith: REPORT_PREFIX } },
  });
  await prisma.category.deleteMany({
    where: { nameEn: { startsWith: REPORT_PREFIX } },
  });
};

const createCategory = () =>
  prisma.category.create({
    data: {
      nameEn: `${REPORT_PREFIX} Category ${Date.now()} ${Math.random()}`,
      nameMy: REPORT_PREFIX,
      nameTh: REPORT_PREFIX,
      orderIndex: 999,
    },
  });

const createMenuItem = async (nameSuffix: string) => {
  const category = await createCategory();
  return prisma.menuItem.create({
    data: {
      categoryId: category.id,
      nameEn: `${REPORT_PREFIX} ${nameSuffix} ${Date.now()} ${Math.random()}`,
      nameMy: `${REPORT_PREFIX} ${nameSuffix}`,
      nameTh: `${REPORT_PREFIX} ${nameSuffix}`,
      price: 10,
      isAvailable: true,
      isActive: true,
    },
  });
};

const createOrder = async (args: {
  createdAt: Date;
  paymentMethod?: "CASH" | "PROMPTPAY";
  grandTotal: number;
  status?: "OPEN" | "COMPLETED";
}) =>
  prisma.order.create({
    data: {
      orderNumber: `REPORT-SERVICE-TEST-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      orderType: "DINE_IN",
      status: args.status ?? "COMPLETED",
      paymentStatus: "PAID",
      paymentMethod: args.paymentMethod ?? "CASH",
      subtotal: args.grandTotal,
      grandTotal: args.grandTotal,
      createdAt: args.createdAt,
    },
  });

databaseTest("report queries bucket revenue by shop timezone day and hour", async () => {
  assertSafeTestDatabase();
  await clearReportFixtures();

  try {
    await createOrder({
      createdAt: new Date("2026-08-05T16:30:00.000Z"),
      paymentMethod: "CASH",
      grandTotal: 50,
    }); // 23:30 on 2026-08-05 in Asia/Bangkok
    await createOrder({
      createdAt: new Date("2026-08-05T18:30:00.000Z"),
      paymentMethod: "PROMPTPAY",
      grandTotal: 100,
    }); // 01:30 on 2026-08-06 in Asia/Bangkok
    await createOrder({
      createdAt: new Date("2026-08-06T16:00:00.000Z"),
      paymentMethod: "CASH",
      grandTotal: 25,
    }); // 23:00 on 2026-08-06 in Asia/Bangkok

    const salesTrend = await getSalesTrend({ start: "2026-08-06", end: "2026-08-06" });
    assert.deepEqual(salesTrend, [{ date: "2026-08-06", revenue: 125 }]);

    const dailyBreakdown = await getDailySalesBreakdown({
      start: "2026-08-06",
      end: "2026-08-06",
    });
    assert.deepEqual(dailyBreakdown, [{ date: "2026-08-06", cash: 25, bank: 100, total: 125 }]);

    const hourlySales = await getHourlySales({ date: "2026-08-06" });
    assert.equal(hourlySales[1]?.sales, 100);
    assert.equal(hourlySales[23]?.sales, 25);
    assert.equal(
      hourlySales.reduce((sum, row) => sum + row.sales, 0),
      125,
    );
  } finally {
    await clearReportFixtures();
  }
});

databaseTest(
  "paid open orders are included in sales trend, hourly sales, and top items",
  async () => {
    assertSafeTestDatabase();
    await clearReportFixtures();

    try {
      const cashOrder = await createOrder({
        createdAt: new Date("2026-08-06T07:30:00.000Z"),
        paymentMethod: "CASH",
        grandTotal: 80,
        status: "OPEN",
      });
      const bankOrder = await createOrder({
        createdAt: new Date("2026-08-06T09:45:00.000Z"),
        paymentMethod: "PROMPTPAY",
        grandTotal: 120,
        status: "OPEN",
      });
      // Top-item reports aggregate real item lines, not order totals alone.
      await prisma.orderItem.createMany({
        data: [
          {
            orderId: cashOrder.id,
            manualName: `${REPORT_PREFIX} Cash item`,
            quantity: 1,
            unitPrice: 80,
            lineTotal: 80,
          },
          {
            orderId: bankOrder.id,
            manualName: `${REPORT_PREFIX} Bank item`,
            quantity: 1,
            unitPrice: 120,
            lineTotal: 120,
          },
        ],
      });

      const salesTrend = await getSalesTrend({ start: "2026-08-06", end: "2026-08-06" });
      assert.deepEqual(salesTrend, [{ date: "2026-08-06", revenue: 200 }]);

      const hourlySales = await getHourlySales({ date: "2026-08-06" });
      assert.equal(hourlySales[14]?.sales, 80);
      assert.equal(hourlySales[16]?.sales, 120);

      const topItems = await getTopItems({ start: "2026-08-06", end: "2026-08-06" });
      assert.equal(topItems.length, 2);
      assert.equal(topItems[0]?.revenue, 120);
      assert.equal(topItems[1]?.revenue, 80);
    } finally {
      await clearReportFixtures();
    }
  },
);

databaseTest("item-based reports exclude cancelled order items", async () => {
  assertSafeTestDatabase();
  await clearReportFixtures();

  const menuItem = await createMenuItem("Milk Tea");

  try {
    const order = await createOrder({
      createdAt: new Date("2026-08-06T05:00:00.000Z"),
      paymentMethod: "CASH",
      grandTotal: 70,
    });

    await prisma.orderItem.createMany({
      data: [
        {
          orderId: order.id,
          menuItemId: menuItem.id,
          quantity: 2,
          status: "ACTIVE",
          unitPrice: 10,
          addOnTotal: 0,
          modifierTotal: 0,
          boxFeeTotal: 0,
          lineTotal: 20,
        },
        {
          orderId: order.id,
          menuItemId: menuItem.id,
          quantity: 5,
          status: "CANCELLED",
          unitPrice: 10,
          addOnTotal: 0,
          modifierTotal: 0,
          boxFeeTotal: 0,
          lineTotal: 50,
        },
      ],
    });

    const salesTrend = await getSalesTrend({
      start: "2026-08-06",
      end: "2026-08-06",
      itemId: menuItem.id,
    });
    assert.deepEqual(salesTrend, [{ date: "2026-08-06", revenue: 20 }]);

    const topItems = await getTopItems({
      start: "2026-08-06",
      end: "2026-08-06",
    });
    assert.equal(topItems.length, 1);
    assert.equal(topItems[0]?.units_sold, 2);
    assert.equal(topItems[0]?.revenue, 20);
    assert.match(topItems[0]?.product ?? "", /Milk Tea/);
  } finally {
    await clearReportFixtures();
  }
});

databaseTest(
  "after-midnight payment is counted on the shop payment date and preserves sold names",
  async () => {
    await clearReportFixtures();
    try {
      const item = await createMenuItem("New name");
      const order = await createOrder({
        createdAt: new Date("2026-08-05T16:59:59Z"),
        grandTotal: 10,
      });
      await prisma.order.update({
        where: { id: order.id },
        data: {
          paidAt: new Date("2026-08-05T17:00:01Z"),
          items: {
            create: {
              menuItemId: item.id,
              soldNameEn: "Original tea",
              quantity: 1,
              unitPrice: 10,
              lineTotal: 10,
            },
          },
        },
      });
      const date = "2026-08-06";
      const range = { start: date, end: date };
      assert.equal((await getSummary({ start: "2026-08-05", end: "2026-08-05" })).revenue, 0);
      assert.equal((await getSummary(range)).cash_sales, 10);
      assert.equal((await getSalesTrend({ ...range, item: "Original tea" }))[0]?.revenue, 10);
      assert.equal((await getHourlySales({ date }))[0]?.sales, 10);
      assert.equal((await getDailySalesBreakdown(range))[0]?.total, 10);
      assert.equal((await getTopItems(range))[0]?.product, "Original tea");
    } finally {
      await clearReportFixtures();
    }
  },
);

databaseTest(
  "staff use, reports and ingredient usage agree at both shop-midnight boundaries",
  async () => {
    assertSafeTestDatabase();
    await clearReportFixtures();
    const item = await createMenuItem("midnight");
    const ingredient = await prisma.ingredient.create({ data: { name: item.nameEn, unit: "kg" } });
    try {
      const instants = [
        "2026-08-05T16:59:59.999Z",
        "2026-08-05T17:00:00.000Z",
        "2026-08-06T16:59:59.999Z",
        "2026-08-06T17:00:00.000Z",
      ].map((iso) => new Date(iso));
      await prisma.dishAdjustment.createMany({
        data: instants.map((createdAt, i) => ({
          menuItemId: item.id,
          createdAt,
          quantity: i + 1,
          reason: "STAFF_CONSUMPTION" as const,
        })),
      });
      await prisma.inventoryTransaction.createMany({
        data: instants.map((created_at, i) => ({
          ingredient_id: ingredient.id,
          type: "USED" as const,
          created_at,
          previous_stock: 10,
          new_stock: 10 - (i + 1),
          quantity: i + 1,
        })),
      });
      const transactions = await prisma.inventoryTransaction.findMany({
        where: { ingredient_id: ingredient.id },
        orderBy: { created_at: "asc" },
      });
      const batch = await prisma.inventoryBatch.create({
        data: {
          ingredient_id: ingredient.id,
          original_quantity: 10,
          remaining_quantity: 0,
          purchased_at: instants[0]!,
          unit_cost: 2,
          total_cost: 20,
        },
      });
      // Usage rows can be written later than the withdrawal. The transaction sets the day.
      await prisma.inventoryBatchUsage.createMany({
        data: transactions.map((t) => ({
          inventory_batch_id: batch.id,
          inventory_transaction_id: t.id,
          quantity: t.quantity,
          unit_cost: 2,
          total_cost: t.quantity * 2,
          created_at: instants[3]!,
        })),
      });
      const date = "2026-08-06";
      const range = { start: date, end: date };
      const detail = (await getDishAdjustments(range)).filter((r) => r.menuItemId === item.id);
      assert.deepEqual(
        detail.map((r) => r.quantity),
        [3, 2],
      );
      const report = (await getStaffConsumption(range)).filter((r) => r.menuItemId === item.id);
      assert.deepEqual(
        report.map((r) => [r.date, r.quantity]),
        [
          [date, 2],
          [date, 3],
        ],
      );
      const costs = await getIngredientUsageSummary(range);
      assert.deepEqual(
        costs.filter((row) => row.name === ingredient.name),
        [{ name: ingredient.name, unit: "kg", quantity: 5, avgUnitCost: 2, totalCost: 10 }],
      );
      const usage = await getDailyUsage({ date });
      assert.equal(usage.find((r) => r.ingredient_id === ingredient.id)?.quantity, 5);
      assert.equal(
        (
          await getStaffConsumption({
            start: instants[1]!.toISOString(),
            end: instants[2]!.toISOString(),
          })
        ).filter((r) => r.menuItemId === item.id).length,
        2,
      );
    } finally {
      await prisma.inventoryBatchUsage.deleteMany({
        where: { inventoryBatch: { ingredient_id: ingredient.id } },
      });
      await prisma.inventoryBatch.deleteMany({ where: { ingredient_id: ingredient.id } });
      await prisma.inventoryTransaction.deleteMany({ where: { ingredient_id: ingredient.id } });
      await prisma.ingredient.delete({ where: { id: ingredient.id } });
      await clearReportFixtures();
    }
  },
);

test("insight presets use shop dates and compare equal inclusive periods across leap days", () => {
  assert.deepEqual(insightPeriod({ period: "weekly" }, "2026-01-02"), {
    start: "2025-12-27",
    end: "2026-01-02",
  });
  assert.deepEqual(insightPeriod({ period: "monthly" }, "2024-02-29"), {
    start: "2024-02-01",
    end: "2024-02-29",
  });
  assert.deepEqual(comparisonPeriod("2024-03-01", "2024-03-03"), {
    start: "2024-02-27",
    end: "2024-02-29",
  });
  assert.throws(() =>
    insightPeriod({ period: "custom", start: "2024-02-30", end: "2024-03-30" }, "2024-05-01"),
  );
  assert.throws(() => insightPeriod({ period: "bad" }, "2024-05-01"));
});

databaseTest(
  "insights count a grouped payment once and keep missing costs out of full valuation",
  async () => {
    assertSafeTestDatabase();
    const range = { start: "2059-09-18", end: "2059-09-18" };
    const baseline = await getReportInsights(range);
    const paymentId = randomUUID();
    const actorId = randomUUID();
    const item = await createMenuItem("retail");
    const sku = "TEST-" + randomUUID();
    const createdAt = new Date("2059-09-17T11:00:00Z");
    const paidAt = new Date("2059-09-17T17:00:00Z"); // Bangkok midnight
    try {
      await prisma.menuItem.update({
        where: { id: item.id },
        data: { sku, hasStockTracking: true, stock: 3, sendToKitchen: false },
      });
      const receipt = { menuItemId: item.id, itemName: item.nameEn, sku, actorId, quantity: 3 };
      await prisma.productReceipt.create({
        data: { ...receipt, reference: "first", createdAt, unitCost: 5.5 },
      });
      await prisma.productReceipt.create({
        data: { ...receipt, reference: "other", createdAt: paidAt, sku: "OTHER", unitCost: 99 },
      });
      const one = await createOrder({ createdAt, grandTotal: 20 });
      const two = await createOrder({ createdAt, grandTotal: 30 });
      await prisma.order.updateMany({
        where: { id: { in: [one.id, two.id] } },
        data: { paymentId, paidAt },
      });
      await prisma.auditEvent.create({
        data: {
          entityId: paymentId,
          actorId,
          entityType: "Payment",
          action: "CONFIRMED",
          details: {},
        },
      });
      const line = await prisma.orderItem.create({
        data: {
          orderId: one.id,
          menuItemId: item.id,
          soldSku: sku,
          soldNameEn: "Original label",
          quantity: 2,
          unitPrice: 10,
          lineTotal: 20,
          sendToKitchen: false,
          trackedAtSale: true,
        },
      });
      await prisma.retailReturn.create({
        data: {
          id: randomUUID(),
          orderItemId: line.id,
          actorId,
          quantity: 1,
          restocked: false,
          refund: 10,
          createdAt: paidAt,
        },
      });
      const report = await getReportInsights(range);
      assert.equal(report.summary.net_sales, 40);
      assert.equal(report.summary.refunds, 10);
      assert.equal(report.prior?.summary.revenue, 0);
      assert.equal(report.summary.retail?.estimatedGrossProfit, null);
      assert.deepEqual(report.cashiers, [
        {
          name: "Former staff",
          payments: 1,
          orders: 2,
          cash: 50,
          promptPay: 0,
          card: 0,
          gross: 50,
        },
      ]);
      assert.deepEqual(report.topSkus, [{ sku, name: "Original label", units: 2, sales: 20 }]);
      assert.equal(report.valuation.knownValue, baseline.valuation.knownValue + 16.5);
      await prisma.productReceipt.create({
        data: { ...receipt, reference: "last", createdAt: paidAt, unitCost: null },
      });
      const updated = await getReportInsights(range);
      assert.equal(updated.valuation.unpricedUnits, baseline.valuation.unpricedUnits + 3);
      assert.equal(updated.valuation.totalValue, null);
      assert.equal(updated.valuation.knownValue, baseline.valuation.knownValue);
    } finally {
      await prisma.auditEvent.deleteMany({ where: { entityId: paymentId } });
      await prisma.retailReturn.deleteMany({ where: { actorId } });
      await prisma.productReceipt.deleteMany({ where: { menuItemId: item.id } });
      await clearReportFixtures();
    }
  },
);

databaseTest(
  "daily sales breakdown keeps decimal cash and bank totals exact to one satang",
  async () => {
    assertSafeTestDatabase();
    await clearReportFixtures();
    const range = { start: "2026-08-09", end: "2026-08-09" };
    const createdAt = new Date("2026-08-09T08:00:00.000Z");
    try {
      await createOrder({ createdAt, paymentMethod: "CASH", grandTotal: 0.1 });
      await createOrder({ createdAt, paymentMethod: "PROMPTPAY", grandTotal: 0.2 });
      const [row] = await getDailySalesBreakdown(range);
      assert.equal(row?.total, 0.3);
      assert.equal(row?.total, (await getSummary(range)).revenue);
    } finally {
      await clearReportFixtures();
      await prisma.$disconnect();
    }
  },
);
