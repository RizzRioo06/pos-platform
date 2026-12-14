import { prisma } from "../config/prisma";
import type { Prisma } from "@prisma/client";
import { ApiError } from "../utils/errors";

const parseId = (value: string, fieldName: string): number => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, `${fieldName} is invalid`);
  }
  return id;
};

const parseNumber = (value: unknown, fieldName: string): number => {
  const num = typeof value === "string" ? Number(value) : Number(value);
  if (!Number.isFinite(num)) {
    throw new ApiError(400, `${fieldName} is invalid`);
  }
  return num;
};

const ensurePositive = (value: number, fieldName: string): number => {
  if (value <= 0) {
    throw new ApiError(400, `${fieldName} must be > 0`);
  }
  return value;
};

const normalizeString = (value: unknown, fieldName: string): string => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    throw new ApiError(400, `${fieldName} is required`);
  }
  return text;
};

const parseDate = (value: unknown, fieldName: string): Date => {
  const date = value instanceof Date ? value : new Date(String(value));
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

export const getExpenses = async (filters?: { type?: unknown; date?: unknown }) => {
  const type = parseExpenseType(filters?.type);
  let range: { gte: Date; lt: Date } | undefined;

  if (filters?.date !== undefined) {
    const date = parseDate(filters.date, "expense_date");
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    range = { gte: start, lt: end };
  }

  return prisma.expense.findMany({
    where: {
      ...(type ? { type } : {}),
      ...(range ? { expense_date: range } : {}),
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
};

export const getExpensesByDate = async (dateValue: string) => {
  const date = parseDate(dateValue, "expense_date");
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  return prisma.expense.findMany({
    where: {
      expense_date: {
        gte: start,
        lt: end,
      },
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
};

export const createExpense = async (payload: {
  title?: unknown;
  amount?: unknown;
  notes?: unknown;
  expense_date?: unknown;
  type?: unknown;
  ingredientId?: unknown;
}) => {
  const title = normalizeString(payload.title, "Title");
  const amount = ensurePositive(parseNumber(payload.amount, "Amount"), "Amount");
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
  const expenseId = parseId(id, "Expense id");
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
    data.title = normalizeString(payload.title, "Title");
  }
  if (payload.amount !== undefined) {
    data.amount = ensurePositive(parseNumber(payload.amount, "Amount"), "Amount");
  }
  if (payload.notes !== undefined) {
    data.notes = normalizeNotes(payload.notes) ?? null;
  }
  if (payload.expense_date !== undefined) {
    data.expense_date = parseDate(payload.expense_date, "expense_date");
  }

  if (Object.keys(data).length === 0) {
    throw new ApiError(400, "No fields to update");
  }

  return prisma.expense.update({
    where: { id: expenseId },
    data,
  });
};

const getEditableRestock = async (
  tx: Prisma.TransactionClient,
  expenseId: number,
) => {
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
    throw new ApiError(409, "This restock cannot be changed because some of its stock has already been used");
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
  const expenseId = parseId(id, "Expense id");
  const quantity = ensurePositive(parseNumber(payload.quantity, "Quantity"), "Quantity");
  const amount = ensurePositive(parseNumber(payload.amount, "Amount"), "Amount");
  const notes = normalizeNotes(payload.notes) ?? null;
  const expenseDate = parseDate(payload.expense_date, "expense_date");

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await getEditableRestock(tx, expenseId);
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
  const expenseId = parseId(id, "Expense id");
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
