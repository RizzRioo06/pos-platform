import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";

import { z } from "zod";
import { inventoryId, positiveNumber, requiredText } from "../validators/inventoryFields";

const parseMenuId = (value: unknown) => {
  const id = requiredText(value, "menuId");
  if (!z.guid().safeParse(id).success) throw new ApiError(400, "menuId is invalid");
  return id;
};

const normalizeIngredients = (value: unknown) => {
  if (!Array.isArray(value)) {
    throw new ApiError(400, "ingredients must be an array");
  }

  const normalized = value.map((item) => {
    const ingredientId = inventoryId(item?.ingredientId, "ingredientId");
    const quantity = positiveNumber(item?.quantity, "quantity");
    return { ingredientId, quantity };
  });

  const uniqueIds = new Set(normalized.map((item) => item.ingredientId));
  if (uniqueIds.size !== normalized.length) {
    throw new ApiError(400, "Duplicate ingredientId is not allowed");
  }

  return normalized;
};

const ensureMenuExists = async (menuId: string) => {
  const menu = await prisma.menuItem.findUnique({ where: { id: menuId } });
  if (!menu) {
    throw new ApiError(404, "Menu item not found");
  }
};

const ensureIngredientsExist = async (ingredientIds: number[]) => {
  const rows = await prisma.ingredient.findMany({
    where: { id: { in: ingredientIds } },
    select: { id: true },
  });

  const foundIds = new Set(rows.map((row) => row.id));
  const missing = ingredientIds.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    throw new ApiError(404, `Ingredient not found: ${missing.join(", ")}`);
  }
};

const buildRecipeResponse = (
  menuId: string,
  items: Array<{
    ingredient_id: number;
    quantity: number;
    ingredient: { name: string; unit: string };
  }>,
) => {
  return {
    menuId,
    ingredients: items.map((item) => ({
      ingredientId: item.ingredient_id,
      ingredientName: item.ingredient.name,
      unit: item.ingredient.unit,
      quantity: item.quantity,
    })),
  };
};

export const createRecipe = async (payload: { menuId?: unknown; ingredients?: unknown }) => {
  const menuId = parseMenuId(payload.menuId);
  const ingredients = normalizeIngredients(payload.ingredients);

  await ensureMenuExists(menuId);
  await ensureIngredientsExist(ingredients.map((item) => item.ingredientId));

  const existing = await prisma.recipeItem.count({
    where: { menu_id: menuId },
  });

  if (existing > 0) {
    throw new ApiError(409, "Recipe already exists. Use PATCH to update.");
  }

  await prisma.recipeItem.createMany({
    data: ingredients.map((item) => ({
      menu_id: menuId,
      ingredient_id: item.ingredientId,
      quantity: item.quantity,
    })),
  });

  const items = await prisma.recipeItem.findMany({
    where: { menu_id: menuId },
    include: { ingredient: { select: { name: true, unit: true } } },
    orderBy: { id: "asc" },
  });

  return buildRecipeResponse(menuId, items);
};

export const getRecipeByMenuId = async (menuIdValue: string) => {
  const menuId = parseMenuId(menuIdValue);
  await ensureMenuExists(menuId);

  const items = await prisma.recipeItem.findMany({
    where: { menu_id: menuId },
    include: { ingredient: { select: { name: true, unit: true } } },
    orderBy: { id: "asc" },
  });

  return buildRecipeResponse(menuId, items);
};

export const updateRecipe = async (menuIdValue: string, payload: { ingredients?: unknown }) => {
  const menuId = parseMenuId(menuIdValue);
  const ingredients = normalizeIngredients(payload.ingredients);

  await ensureMenuExists(menuId);
  await ensureIngredientsExist(ingredients.map((item) => item.ingredientId));

  await prisma.$transaction(async (tx) => {
    await tx.recipeItem.deleteMany({ where: { menu_id: menuId } });
    await tx.recipeItem.createMany({
      data: ingredients.map((item) => ({
        menu_id: menuId,
        ingredient_id: item.ingredientId,
        quantity: item.quantity,
      })),
    });
  });

  const items = await prisma.recipeItem.findMany({
    where: { menu_id: menuId },
    include: { ingredient: { select: { name: true, unit: true } } },
    orderBy: { id: "asc" },
  });

  return buildRecipeResponse(menuId, items);
};

export const deleteRecipe = async (menuIdValue: string) => {
  const menuId = parseMenuId(menuIdValue);
  await ensureMenuExists(menuId);

  const result = await prisma.recipeItem.deleteMany({
    where: { menu_id: menuId },
  });

  return { menuId, deletedCount: result.count };
};
