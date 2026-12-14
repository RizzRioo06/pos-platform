import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../../src/config/prisma";
import {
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
    assert.deepEqual(dailyBreakdown, [
      { date: "2026-08-06", cash: 25, bank: 100, total: 125 },
    ]);

    const hourlySales = await getHourlySales({ date: "2026-08-06" });
    assert.equal(hourlySales[1]?.sales, 100);
    assert.equal(hourlySales[23]?.sales, 25);
    assert.equal(hourlySales.reduce((sum, row) => sum + row.sales, 0), 125);
  } finally {
    await clearReportFixtures();
  }
});

databaseTest("paid open orders are included in sales trend, hourly sales, and top items", async () => {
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
        { orderId: cashOrder.id, manualName: `${REPORT_PREFIX} Cash item`, quantity: 1, unitPrice: 80, lineTotal: 80 },
        { orderId: bankOrder.id, manualName: `${REPORT_PREFIX} Bank item`, quantity: 1, unitPrice: 120, lineTotal: 120 },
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
});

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
