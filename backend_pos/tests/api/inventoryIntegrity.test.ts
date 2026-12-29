import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { correctInventoryExpense, expenseDay } from "../../src/services/expense.service";
import { prisma } from "../../src/config/prisma";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import {
  createIngredient,
  updateIngredient,
  useIngredient,
  wasteIngredient,
  restockIngredient,
} from "../../src/services/inventory.service";

const name = randomUUID();
before(() => assertSafeTestDatabase());
after(async () => {
  assertSafeTestDatabase();
  const owned = { ingredient: { name } };
  await prisma.inventoryBatchUsage.deleteMany({ where: { inventoryBatch: owned } });
  await prisma.expense.deleteMany({ where: owned });
  await prisma.inventoryBatch.deleteMany({ where: owned });
  await prisma.inventoryTransaction.deleteMany({ where: owned });
  await prisma.ingredient.deleteMany({ where: { name } });
  await prisma.$disconnect();
});
const create = () =>
  createIngredient({ name, unit: "kg", minimum_stock: 0, current_stock: 10, initial_cost: 100 });
test("changing ingredient units preserves total FIFO value, waste history and future consumption", async () => {
  const ingredient = await create();
  const ingredientId = ingredient.id;
  await wasteIngredient({ ingredientId, quantity: 1 });
  await updateIngredient(String(ingredientId), { unit: "g" });
  const batch = await prisma.inventoryBatch.findFirstOrThrow({
    where: { ingredient_id: ingredientId },
    include: { usages: true },
  });
  assert.equal(batch.remaining_quantity, 9000);
  assert.equal(batch.unit_cost, 0.01);
  assert.equal(batch.usages[0]?.quantity, 1000);
  assert.equal(batch.usages[0]?.unit_cost, 0.01);
  assert.equal(batch.usages[0]?.total_cost, 10);
  const result = await useIngredient({ ingredientId, quantity: 1000 });
  const used = await prisma.inventoryBatchUsage.findFirstOrThrow({
    where: { inventory_transaction_id: result.transaction.id },
  });
  assert.equal(used.total_cost, 10);
  await updateIngredient(String(ingredientId), { unit: "kg" });
  assert.equal(
    (await prisma.ingredient.findUniqueOrThrow({ where: { id: ingredientId } })).current_stock,
    8,
  );
});
test("simultaneous ingredient movements conserve stock and available batch balances", async () => {
  const ingredientId = (await create()).id;
  await Promise.all([
    restockIngredient({ ingredientId, quantity: 3, cost: 30 }),
    useIngredient({ ingredientId, quantity: 2 }),
    wasteIngredient({ ingredientId, quantity: 1 }),
  ]);
  const ingredient = await prisma.ingredient.findUniqueOrThrow({
    where: { id: ingredientId },
    include: { batches: true },
  });
  assert.equal(ingredient.current_stock, 10);
  assert.equal(
    ingredient.batches.reduce((sum, r) => sum + r.remaining_quantity, 0),
    10,
  );
  const results = await Promise.allSettled(
    [1, 2].map(() => useIngredient({ ingredientId, quantity: 7 })),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (await prisma.ingredient.findUniqueOrThrow({ where: { id: ingredientId } })).current_stock,
    3,
  );
});

test("correcting a restock preserves the purchase time unless its accounting day changes", async () => {
  const ingredient = await create();
  const original = await prisma.expense.findFirstOrThrow({
    where: { ingredient_id: ingredient.id },
  });
  const payload = { quantity: 12, amount: 120, expense_date: expenseDay(original) };
  const saved = await correctInventoryExpense(String(original.id), payload);
  assert.equal(+saved.expense_date, +original.expense_date);
  const changed = await correctInventoryExpense(String(original.id), {
    ...payload,
    expense_date: "2090-03-01",
  });
  assert.equal(expenseDay(changed), "2090-03-01");
  const batch = await prisma.inventoryBatch.findUniqueOrThrow({
    where: { id: changed.inventory_batch_id! },
  });
  assert.equal(+batch.purchased_at, +changed.expense_date);
});
