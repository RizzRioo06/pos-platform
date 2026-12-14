import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../../src/config/prisma";
import { getStatistics, getSummary } from "../../src/services/dashboard.service";
import { assertSafeTestDatabase } from "../helpers/testDatabase";

const hasSafeTestDatabase =
  process.env.NODE_ENV === "test" && /test/i.test(process.env.DATABASE_URL ?? "");
const databaseTest = hasSafeTestDatabase ? test : test.skip;

const DASHBOARD_PREFIX = "Dashboard Service Test";

const getTimeZoneDateLabel = (value: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error("Unable to format test date label");
  }

  return `${year}-${month}-${day}`;
};

const shiftDateLabel = (dateLabel: string, days: number) => {
  const [year, month, day] = dateLabel.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

const toBangkokUtcDate = (dateLabel: string, hour: number, minute = 0) =>
  new Date(`${dateLabel}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+07:00`);

const clearDashboardFixtures = async () => {
  assertSafeTestDatabase();
  await prisma.orderItemModifier.deleteMany({
    where: {
      orderItem: {
        order: {
          orderNumber: { startsWith: "DASHBOARD-SERVICE-TEST-" },
        },
      },
    },
  });
  await prisma.orderItemAddOn.deleteMany({
    where: {
      orderItem: {
        order: {
          orderNumber: { startsWith: "DASHBOARD-SERVICE-TEST-" },
        },
      },
    },
  });
  await prisma.orderItem.deleteMany({
    where: {
      order: {
        orderNumber: { startsWith: "DASHBOARD-SERVICE-TEST-" },
      },
    },
  });
  await prisma.order.deleteMany({
    where: { orderNumber: { startsWith: "DASHBOARD-SERVICE-TEST-" } },
  });
  await prisma.ingredient.deleteMany({
    where: { name: { startsWith: DASHBOARD_PREFIX } },
  });
};

const createOrder = async (args: {
  createdAt: Date;
  paymentMethod?: "CASH" | "PROMPTPAY";
  grandTotal: number;
}) =>
  prisma.order.create({
    data: {
      orderNumber: `DASHBOARD-SERVICE-TEST-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      orderType: "DINE_IN",
      status: "COMPLETED",
      paymentStatus: "PAID",
      paymentMethod: args.paymentMethod ?? "CASH",
      subtotal: args.grandTotal,
      grandTotal: args.grandTotal,
      createdAt: args.createdAt,
    },
  });

databaseTest("dashboard summary uses the shop timezone day and counts low stock directly", async () => {
  assertSafeTestDatabase();
  await clearDashboardFixtures();

  const todayLabel = getTimeZoneDateLabel(new Date(), "Asia/Bangkok");
  const previousLabel = shiftDateLabel(todayLabel, -1);

  try {
    await createOrder({
      createdAt: toBangkokUtcDate(todayLabel, 1, 30),
      paymentMethod: "CASH",
      grandTotal: 80,
    });
    await createOrder({
      createdAt: toBangkokUtcDate(previousLabel, 23, 30),
      paymentMethod: "PROMPTPAY",
      grandTotal: 45,
    });

    await prisma.ingredient.createMany({
      data: [
        {
          name: `${DASHBOARD_PREFIX} Low ${Date.now()}`,
          name_mm: DASHBOARD_PREFIX,
          current_stock: 2,
          minimum_stock: 5,
          unit: "kg",
          is_active: true,
        },
        {
          name: `${DASHBOARD_PREFIX} Healthy ${Date.now()}`,
          name_mm: DASHBOARD_PREFIX,
          current_stock: 8,
          minimum_stock: 5,
          unit: "kg",
          is_active: true,
        },
      ],
    });

    const summary = await getSummary();
    assert.equal(summary.todayRevenue, 80);
    assert.equal(summary.todayOrders, 1);
    assert.equal(summary.lowStockCount, 1);
  } finally {
    await clearDashboardFixtures();
  }
});

databaseTest("dashboard statistics group revenue by shop timezone day in SQL", async () => {
  assertSafeTestDatabase();
  await clearDashboardFixtures();

  try {
    await createOrder({
      createdAt: new Date("2026-08-05T16:30:00.000Z"),
      paymentMethod: "CASH",
      grandTotal: 50,
    });
    await createOrder({
      createdAt: new Date("2026-08-05T18:30:00.000Z"),
      paymentMethod: "PROMPTPAY",
      grandTotal: 100,
    });
    await createOrder({
      createdAt: new Date("2026-08-06T16:00:00.000Z"),
      paymentMethod: "CASH",
      grandTotal: 25,
    });

    const statistics = await getStatistics({ from: "2026-08-06", to: "2026-08-06" });
    assert.deepEqual(statistics, [{ date: "2026-08-06", revenue: 125, orders: 2 }]);
  } finally {
    await clearDashboardFixtures();
  }
});
