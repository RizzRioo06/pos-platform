import { lockIngredient } from "./ingredientLock";
import { inventoryId, positiveNumber, requiredText } from "../validators/inventoryFields";
import { shopDayBounds } from "./shopDayBounds";
import {
  queryDateLabel,
  shopDateLabel,
  shiftDateLabel,
  type dateRange,
} from "../utils/shopCalendar";
import { prisma } from "../config/prisma";
import type { Prisma } from "@prisma/client";
import { ApiError } from "../utils/errors";

const parseDate = (value: unknown, fieldName: string): Date => {
  if (typeof value === "string") queryDateLabel(value, fieldName);
  else if (!(value instanceof Date)) throw new ApiError(400, fieldName + " is invalid");
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(400, `${fieldName} is invalid`);
  }
  return date;
};

const normalizeNotes = (value: unknown): string | null | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
};

const parseExpenseType = (value: unknown): "INVENTORY" | "OTHER" | undefined => {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (value === "INVENTORY" || value === "OTHER") {
    return value;
  }
  throw new ApiError(400, "Expense type is invalid");
};

// Manual entries store an accounting day at UTC midnight. Restocks store
// the real purchase instant. Keep both conventions across lists and reports.
export function expenseDay(row: { type: string; expense_date: Date }) {
  return row.type === "INVENTORY"
    ? shopDateLabel(row.expense_date)
    : row.expense_date.toISOString().slice(0, 10);
}

export async function expenseDateFilter(
  range: ReturnType<typeof dateRange>,
  db: Prisma.TransactionClient = prisma,
): Promise<Prisma.ExpenseWhereInput> {
  const manual = {
    gte: new Date(range.startDateLabel),
    lt: new Date(shiftDateLabel(range.endDateLabel, 1)),
  };
  return {
    OR: [
      { type: "OTHER", expense_date: manual },
      { type: "INVENTORY", expense_date: await shopDayBounds(range, db) },
    ],
  };
}

async function inventoryDate(value: unknown) {
  const instant = parseDate(value, "expense_date");
  if (typeof value !== "string" || value.length !== 10) return instant;
  return (await shopDayBounds({ startDateLabel: value, endDateLabel: value })).gte;
}

export const getExpenses = async (filters?: { type?: unknown; date?: unknown }) => {
  const type = parseExpenseType(filters?.type);
  let range: Prisma.ExpenseWhereInput | undefined;
  if (filters?.date !== undefined) {
    const label = queryDateLabel(String(filters.date), "expense_date");
    range = await expenseDateFilter({ startDateLabel: label, endDateLabel: label });
  }

  const rows = await prisma.expense.findMany({
    where: {
      ...(type ? { type } : {}),
      ...range,
    },
    include: {
      ingredient: {
        select: { name_mm: true, name: true },
      },
      inventory_transaction: {
        select: { quantity: true },
      },
    },
    orderBy: { expense_date: "desc" },
  });
  return rows.map((row) => ({ ...row, accountingDay: expenseDay(row) }));
};

export const getExpensesByDate = (date: string) => getExpenses({ date });

export const createExpense = async (payload: {
  title?: unknown;
  amount?: unknown;
  notes?: unknown;
  expense_date?: unknown;
  type?: unknown;
  ingredientId?: unknown;
}) => {
  const title = requiredText(payload.title, "Title");
  const amount = positiveNumber(payload.amount, "Amount");
  const expense_date = parseDate(payload.expense_date, "expense_date");
  const notes = normalizeNotes(payload.notes);
  const type = parseExpenseType(payload.type) ?? "OTHER";

  if (type !== "OTHER") {
    throw new ApiError(400, "Manual expenses must be OTHER");
  }

  return prisma.expense.create({
    data: {
      title,
      amount,
      expense_date,
      type,
      notes: notes ?? null,
      ingredient_id: null,
    },
  });
};

export const updateExpense = async (
  id: string,
  payload: {
    title?: unknown;
    amount?: unknown;
    notes?: unknown;
    expense_date?: unknown;
  },
) => {
  const expenseId = inventoryId(id, "Expense id");
  const existing = await prisma.expense.findUnique({
    where: { id: expenseId },
  });

  if (!existing) {
    throw new ApiError(404, "Expense not found");
  }

  const data: {
    title?: string;
    amount?: number;
    notes?: string | null;
    expense_date?: Date;
  } = {};

  if (payload.title !== undefined) {
    data.title = requiredText(payload.title, "Title");
  }
  if (payload.amount !== undefined) {
    data.amount = positiveNumber(payload.amount, "Amount");
  }
  if (payload.notes !== undefined) {
    data.notes = normalizeNotes(payload.notes) ?? null;
  }
  if (payload.expense_date !== undefined) {
    data.expense_date =
      existing.type === "INVENTORY"
        ? await inventoryDate(payload.expense_date)
        : parseDate(payload.expense_date, "expense_date");
  }

  if (Object.keys(data).length === 0) {
    throw new ApiError(400, "No fields to update");
  }

  return prisma.expense.update({
    where: { id: expenseId },
    data,
  });
};

const getEditableRestock = async (tx: Prisma.TransactionClient, expenseId: number) => {
  const target = await tx.expense.findUnique({
    where: { id: expenseId },
    select: { ingredient_id: true },
  });
  if (target?.ingredient_id) await lockIngredient(tx, target.ingredient_id);
  const expense = await tx.expense.findUnique({
    where: { id: expenseId },
    include: {
      ingredient: true,
      inventory_batch: { include: { usages: { select: { id: true }, take: 1 } } },
      inventory_transaction: true,
    },
  });

  if (!expense) throw new ApiError(404, "Expense not found");
  if (
    expense.type !== "INVENTORY" ||
    !expense.ingredient ||
    !expense.inventory_batch ||
    !expense.inventory_transaction
  ) {
    throw new ApiError(409, "This inventory expense is not linked to an editable restock");
  }
  if (
    expense.inventory_batch.usages.length > 0 ||
    expense.inventory_batch.remaining_quantity !== expense.inventory_batch.original_quantity
  ) {
    throw new ApiError(
      409,
      "This restock cannot be changed because some of its stock has already been used",
    );
  }

  const latestTransaction = await tx.inventoryTransaction.findFirst({
    where: { ingredient_id: expense.ingredient_id! },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  if (latestTransaction?.id !== expense.inventory_transaction.id) {
    throw new ApiError(409, "Only the latest inventory transaction can be corrected or reversed");
  }

  return expense;
};

export const correctInventoryExpense = async (
  id: string,
  payload: { quantity?: unknown; amount?: unknown; notes?: unknown; expense_date?: unknown },
) => {
  const expenseId = inventoryId(id, "Expense id");
  const quantity = positiveNumber(payload.quantity, "Quantity");
  const amount = positiveNumber(payload.amount, "Amount");
  const notes = normalizeNotes(payload.notes) ?? null;
  const requestedDate = await inventoryDate(payload.expense_date);

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await getEditableRestock(tx, expenseId);
    // Editing quantity or notes must not move the purchase to midnight.
    const expenseDate =
      payload.expense_date === expenseDay(existing) ? existing.expense_date : requestedDate;
    const transaction = existing.inventory_transaction!;
    const batch = existing.inventory_batch!;
    const stockDelta = quantity - transaction.quantity;
    const newCurrentStock = existing.ingredient!.current_stock + stockDelta;
    if (newCurrentStock < 0) {
      throw new ApiError(409, "The corrected quantity would make current stock negative");
    }

    await tx.ingredient.update({
      where: { id: existing.ingredient_id! },
      data: { current_stock: newCurrentStock },
    });
    await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: {
        original_quantity: quantity,
        remaining_quantity: quantity,
        unit_cost: amount / quantity,
        total_cost: amount,
        purchased_at: expenseDate,
      },
    });
    await tx.inventoryTransaction.update({
      where: { id: transaction.id },
      data: {
        quantity,
        new_stock: transaction.previous_stock + quantity,
        notes,
        created_at: expenseDate,
      },
    });
    return tx.expense.update({
      where: { id: expenseId },
      data: { amount, notes, expense_date: expenseDate },
      include: {
        ingredient: { select: { name_mm: true, name: true } },
        inventory_transaction: { select: { quantity: true } },
      },
    });
  });
};

export const deleteExpense = async (id: string) => {
  const expenseId = inventoryId(id, "Expense id");
  const existing = await prisma.expense.findUnique({
    where: { id: expenseId },
  });

  if (!existing) {
    throw new ApiError(404, "Expense not found");
  }

  if (existing.type === "INVENTORY") {
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const linked = await getEditableRestock(tx, expenseId);
      const transaction = linked.inventory_transaction!;

      const newCurrentStock = linked.ingredient!.current_stock - transaction.quantity;
      if (newCurrentStock < 0) {
        throw new ApiError(409, "This restock cannot be reversed because current stock is too low");
      }

      await tx.ingredient.update({
        where: { id: linked.ingredient_id! },
        data: { current_stock: newCurrentStock },
      });
      await tx.expense.delete({ where: { id: expenseId } });
      await tx.inventoryBatch.delete({ where: { id: linked.inventory_batch!.id } });
      await tx.inventoryTransaction.delete({ where: { id: transaction.id } });
      return linked;
    });
  }

  return prisma.expense.delete({
    where: { id: expenseId },
  });
};
