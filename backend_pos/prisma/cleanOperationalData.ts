import { databaseUrl } from "../src/config/database";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: databaseUrl });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });
if (process.env.DEMO_MODE === "true")
  throw new Error("Use the guarded demo:reset command for the isolated demo database.");

const main = async () => {
  console.log("Cleaning operational data only...");
  console.log(
    "Preserving menu configuration, add-ons, modifiers, categories, inventory (including stock/history), tables, users, and settings.",
  );

  const result = await prisma.$transaction(async (tx) => {
    // Keep these explicit deletes so the cleanup remains correct even if a
    // database was created before the current cascading foreign keys existed.
    const orderItemModifiers = await tx.orderItemModifier.deleteMany({});
    const orderItemAddOns = await tx.orderItemAddOn.deleteMany({});
    const orderItems = await tx.orderItem.deleteMany({});
    const printJobs = await tx.printJob.deleteMany({});
    const orders = await tx.order.deleteMany({});

    // Dish adjustments are operational history, but inventory records are not.
    // In particular, do not delete ingredients, batches, batch usages,
    // transactions, inventory-linked expenses, or reset current_stock here.
    const dishAdjustments = await tx.dishAdjustment.deleteMany({});

    return {
      orderItemModifiers: orderItemModifiers.count,
      orderItemAddOns: orderItemAddOns.count,
      orderItems: orderItems.count,
      printJobs: printJobs.count,
      orders: orders.count,
      dishAdjustments: dishAdjustments.count,
    };
  });

  console.log("Operational cleanup completed:");
  console.table(result);
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
