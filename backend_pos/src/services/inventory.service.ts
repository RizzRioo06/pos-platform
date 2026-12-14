import { prisma } from "../config/prisma";
import type { Ingredient, Prisma } from "@prisma/client";
import { ApiError } from "../utils/errors";
import { consumeFIFO, createBatch } from "./inventoryBatch.service";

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

const ensureNonNegative = (value: number, fieldName: string): number => {
  if (value < 0) {
    throw new ApiError(400, `${fieldName} must be >= 0`);
  }
  return value;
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

const getUnitConversionFactor = (fromUnit: string, toUnit: string): number | null => {
  const unitsInBase = new Map([
    ["g", { dimension: "mass", value: 1 }],
    ["kg", { dimension: "mass", value: 1000 }],
    ["ml", { dimension: "volume", value: 1 }],
    ["l", { dimension: "volume", value: 1000 }],
  ]);
  const fromBase = unitsInBase.get(fromUnit.trim().toLowerCase());
  const toBase = unitsInBase.get(toUnit.trim().toLowerCase());

  if (!fromBase || !toBase || fromBase.dimension !== toBase.dimension) return null;
  return fromBase.value / toBase.value;
};

export const getInventory = async (includeArchived = false) => {
  return prisma.ingredient.findMany({
    ...(includeArchived ? {} : { where: { is_active: true } }),
    orderBy: {
      created_at: "desc",
    },
  });
};

export const getIngredientById = async (id: string) => {
  const ingredientId = parseId(id, "Ingredient id");
  const ingredient = await prisma.ingredient.findUnique({
    where: { id: ingredientId },
  });

  if (!ingredient) {
    throw new ApiError(404, "Ingredient not found");
  }

  return ingredient;
};

export const createIngredient = async (payload: {
  name?: unknown;
  name_mm?: unknown;
  current_stock?: unknown;
  minimum_stock?: unknown;
  unit?: unknown;
  initial_cost?: unknown;
}) => {
  const name = normalizeString(payload.name, "Name");
  const nameMmValue = payload.name_mm ?? name;
  const name_mm = normalizeString(nameMmValue, "Myanmar name");
  const unit = normalizeString(payload.unit, "Unit");
  const current_stock = ensureNonNegative(
    parseNumber(payload.current_stock, "current_stock"),
    "current_stock",
  );
  const minimum_stock = ensureNonNegative(
    parseNumber(payload.minimum_stock, "minimum_stock"),
    "minimum_stock",
  );

  // If there is an initial stock > 0, create ingredient and restock atomically
  if (current_stock > 0) {
    const initialCost = payload.initial_cost;
    const cost = ensurePositive(parseNumber(initialCost, "initial_cost"), "initial_cost");
    const purchased_at = new Date();

    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const ingredient = await tx.ingredient.create({
        data: {
          name,
          name_mm,
          unit,
          current_stock: 0,
          minimum_stock,
        },
      });

      const unit_cost = cost / current_stock;

      const batch = await createBatch(tx, {
        ingredientId: ingredient.id,
        quantity: current_stock,
        unit_cost,
        total_cost: cost,
        purchased_at,
      });

      const transaction = await tx.inventoryTransaction.create({
        data: {
          ingredient_id: ingredient.id,
          type: "RESTOCK",
          quantity: current_stock,
          previous_stock: 0,
          new_stock: current_stock,
          notes: null,
        },
      });

      const expense = await tx.expense.create({
        data: {
          title: `${ingredient.name} restock`,
          amount: cost,
          type: "INVENTORY",
          ingredient_id: ingredient.id,
          notes: null,
          expense_date: purchased_at,
          inventory_batch_id: batch.id,
          inventory_transaction_id: transaction.id,
        },
      });

      const updatedIngredient = await tx.ingredient.update({
        where: { id: ingredient.id },
        data: { current_stock: current_stock },
      });

      return updatedIngredient;
    });
  }

  return prisma.ingredient.create({
    data: {
      name,
      name_mm,
      unit,
      current_stock,
      minimum_stock,
    },
  });
};

export const updateIngredient = async (
  id: string,
  payload: {
    name?: unknown;
    name_mm?: unknown;
    minimum_stock?: unknown;
    unit?: unknown;
  },
) => {
  const ingredientId = parseId(id, "Ingredient id");
  const existing = await prisma.ingredient.findUnique({
    where: { id: ingredientId },
  });

  if (!existing) {
    throw new ApiError(404, "Ingredient not found");
  }

  const nextUnit = payload.unit === undefined
    ? existing.unit
    : normalizeString(payload.unit, "Unit");
  const unitConversionFactor = getUnitConversionFactor(existing.unit, nextUnit);
  const unitChanged = existing.unit.trim().toLowerCase() !== nextUnit.trim().toLowerCase();

  const data: {
    name?: string;
    name_mm?: string;
    current_stock?: number;
    minimum_stock?: number;
    unit?: string;
  } = {};
  if (payload.name !== undefined) {
    data.name = normalizeString(payload.name, "Name");
  }
  if (payload.name_mm !== undefined) {
    data.name_mm = normalizeString(payload.name_mm, "Myanmar name");
  }
  if (payload.minimum_stock !== undefined) {
    data.minimum_stock = ensureNonNegative(
      parseNumber(payload.minimum_stock, "minimum_stock"),
      "minimum_stock",
    );
  }
  if (payload.unit !== undefined) {
    data.unit = nextUnit;
    if (unitChanged && unitConversionFactor !== null) {
      data.current_stock = existing.current_stock * unitConversionFactor;
    }
  }

  if (Object.keys(data).length === 0) {
    throw new ApiError(400, "No fields to update");
  }

  if (!unitChanged || unitConversionFactor === null) {
    return prisma.ingredient.update({
      where: { id: ingredientId },
      data,
    });
  }

  return prisma.$transaction(async (tx) => {
    await tx.inventoryBatch.updateMany({
      where: { ingredient_id: ingredientId },
      data: {
        original_quantity: { multiply: unitConversionFactor },
        remaining_quantity: { multiply: unitConversionFactor },
      },
    });
    await tx.inventoryTransaction.updateMany({
      where: { ingredient_id: ingredientId },
      data: {
        quantity: { multiply: unitConversionFactor },
        previous_stock: { multiply: unitConversionFactor },
        new_stock: { multiply: unitConversionFactor },
      },
    });
    await tx.recipeItem.updateMany({
      where: { ingredient_id: ingredientId },
      data: { quantity: { multiply: unitConversionFactor } },
    });

    return tx.ingredient.update({
      where: { id: ingredientId },
      data,
    });
  });
};

export const deleteIngredient = async (id: string) => {
  const ingredientId = parseId(id, "Ingredient id");
  const existing = await prisma.ingredient.findUnique({
    where: { id: ingredientId },
  });

  if (!existing) {
    throw new ApiError(404, "Ingredient not found");
  }

  const [transactions, expenses, batches, recipes] = await Promise.all([
    prisma.inventoryTransaction.count({ where: { ingredient_id: ingredientId } }),
    prisma.expense.count({ where: { ingredient_id: ingredientId } }),
    prisma.inventoryBatch.count({ where: { ingredient_id: ingredientId } }),
    prisma.recipeItem.count({ where: { ingredient_id: ingredientId } }),
  ]);

  if (recipes > 0) {
    throw new ApiError(409, "Remove this ingredient from all recipes before archiving it");
  }
  if (existing.current_stock !== 0) {
    throw new ApiError(409, "Stock must be zero before this ingredient can be archived");
  }

  if (transactions + expenses + batches === 0) {
    const ingredient = await prisma.ingredient.delete({ where: { id: ingredientId } });
    return { ingredient, disposition: "DELETED" as const };
  }

  const ingredient = await prisma.ingredient.update({
    where: { id: ingredientId },
    data: { is_active: false },
  });
  return { ingredient, disposition: "ARCHIVED" as const };
};

export const restoreIngredient = async (id: string) => {
  const ingredientId = parseId(id, "Ingredient id");
  const existing = await prisma.ingredient.findUnique({ where: { id: ingredientId } });
  if (!existing) throw new ApiError(404, "Ingredient not found");

  return prisma.ingredient.update({
    where: { id: ingredientId },
    data: { is_active: true },
  });
};

export const restockIngredient = async (payload: {
  ingredientId?: unknown;
  ingredient_id?: unknown;
  quantity?: unknown;
  cost?: unknown;
  note?: unknown;
  notes?: unknown;
}) => {
  const ingredientIdValue = payload.ingredientId ?? payload.ingredient_id ?? undefined;
  const ingredientId = parseId(String(ingredientIdValue), "ingredientId");
  const quantity = ensurePositive(parseNumber(payload.quantity, "quantity"), "quantity");
  const cost = ensurePositive(parseNumber(payload.cost, "cost"), "cost");
  const noteValue = payload.note ?? payload.notes;
  const notes = typeof noteValue === "string" ? noteValue.trim() : undefined;
  const unit_cost = cost / quantity;
  const purchased_at = new Date();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const ingredient = await tx.ingredient.findUnique({
      where: { id: ingredientId },
    });

    if (!ingredient) {
      throw new ApiError(404, "Ingredient not found");
    }
    if (!ingredient.is_active) {
      throw new ApiError(409, "Archived ingredients cannot be restocked");
    }

    const previous_stock = ingredient.current_stock;
    const new_stock = previous_stock + quantity;

    const updatedIngredient = await tx.ingredient.update({
      where: { id: ingredientId },
      data: { current_stock: new_stock },
    });

    const batch = await createBatch(tx, {
      ingredientId,
      quantity,
      unit_cost,
      total_cost: cost,
      purchased_at,
    });

    const transaction = await tx.inventoryTransaction.create({
      data: {
        ingredient_id: ingredientId,
        type: "RESTOCK",
        quantity,
        previous_stock,
        new_stock,
        notes: notes || null,
      },
    });

    const expense = await tx.expense.create({
      data: {
        title: `${ingredient.name} restock`,
        amount: cost,
        type: "INVENTORY",
        ingredient_id: ingredientId,
        notes: notes || null,
        expense_date: purchased_at,
        inventory_batch_id: batch.id,
        inventory_transaction_id: transaction.id,
      },
    });

    return { ingredient: updatedIngredient, batch, transaction, expense };
  });
};

const reduceStock = async (payload: {
  ingredientId?: unknown;
  ingredient_id?: unknown;
  quantity?: unknown;
  note?: unknown;
  notes?: unknown;
  type: "USED" | "WASTE";
}) => {
  const ingredientIdValue = payload.ingredientId ?? payload.ingredient_id ?? undefined;
  const ingredientId = parseId(String(ingredientIdValue), "ingredientId");
  const quantity = ensurePositive(parseNumber(payload.quantity, "quantity"), "quantity");
  const noteValue = payload.note ?? payload.notes;
  const notes = typeof noteValue === "string" ? noteValue.trim() : undefined;

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const ingredient = await tx.ingredient.findUnique({
      where: { id: ingredientId },
    });

    if (!ingredient) {
      throw new ApiError(404, "Ingredient not found");
    }
    if (!ingredient.is_active) {
      throw new ApiError(409, "Archived ingredients cannot be used or wasted");
    }

    const previous_stock = ingredient.current_stock;
    if (previous_stock < quantity) {
      throw new ApiError(400, "Insufficient stock");
    }

    const new_stock = previous_stock - quantity;

    const updatedIngredient = await tx.ingredient.update({
      where: { id: ingredientId },
      data: { current_stock: new_stock },
    });

    const transaction = await tx.inventoryTransaction.create({
      data: {
        ingredient_id: ingredientId,
        type: payload.type,
        quantity,
        previous_stock,
        new_stock,
        notes: notes || null,
      },
    });

    const usageLines = await consumeFIFO(tx, { ingredientId, quantity });

    if (usageLines.length > 0) {
      await tx.inventoryBatchUsage.createMany({
        data: usageLines.map((line) => ({
          inventory_batch_id: line.inventory_batch_id,
          inventory_transaction_id: transaction.id,
          quantity: line.quantity,
          unit_cost: line.unit_cost,
          total_cost: line.total_cost,
        })),
      });
    }

    return { ingredient: updatedIngredient, transaction };
  });
};

export const useIngredient = async (payload: {
  ingredientId?: unknown;
  ingredient_id?: unknown;
  quantity?: unknown;
  note?: unknown;
  notes?: unknown;
}) => {
  return reduceStock({ ...payload, type: "USED" });
};

export const wasteIngredient = async (payload: {
  ingredientId?: unknown;
  ingredient_id?: unknown;
  quantity?: unknown;
  note?: unknown;
  notes?: unknown;
}) => {
  return reduceStock({ ...payload, type: "WASTE" });
};

export const getLowStock = async () => {
  const ingredients: Ingredient[] = await prisma.ingredient.findMany({
    where: { is_active: true },
    orderBy: {
      created_at: "desc",
    },
  });

  return ingredients.filter((ingredient) => ingredient.current_stock <= ingredient.minimum_stock);
};

export const getTransactions = async () => {
  return prisma.inventoryTransaction.findMany({
    include: { ingredient: true },
    orderBy: { created_at: "desc" },
  });
};

export const getIngredientTransactions = async (id: string) => {
  const ingredientId = parseId(id, "Ingredient id");
  const existing = await prisma.ingredient.findUnique({
    where: { id: ingredientId },
  });

  if (!existing) {
    throw new ApiError(404, "Ingredient not found");
  }

  return prisma.inventoryTransaction.findMany({
    where: { ingredient_id: ingredientId },
    include: { ingredient: true },
    orderBy: { created_at: "desc" },
  });
};

export const getBatches = async (filters?: { ingredientId?: unknown }) => {
  const ingredientId =
    filters?.ingredientId !== undefined && filters?.ingredientId !== null
      ? parseId(String(filters.ingredientId), "Ingredient id")
      : undefined;

  return prisma.inventoryBatch.findMany({
    ...(ingredientId ? { where: { ingredient_id: ingredientId } } : {}),
    include: { ingredient: true },
    orderBy: { purchased_at: "desc" },
  });
};

export const getBatchUsages = async (filters?: { ingredientId?: unknown }) => {
  const ingredientId =
    filters?.ingredientId !== undefined && filters?.ingredientId !== null
      ? parseId(String(filters.ingredientId), "Ingredient id")
      : undefined;

  return prisma.inventoryBatchUsage.findMany({
    ...(ingredientId
      ? { where: { inventoryBatch: { ingredient_id: ingredientId } } }
      : {}),
    include: {
      inventoryBatch: {
        include: {
          ingredient: true,
        },
      },
      inventoryTransaction: {
        select: { id: true, type: true, created_at: true },
      },
    },
    orderBy: { created_at: "desc" },
  });
};
