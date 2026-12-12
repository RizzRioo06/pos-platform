import { prisma } from "../config/prisma";
import { emitMenuUpdated as broadcastMenuUpdated } from "../socket";
import { ApiError } from "../utils/errors";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";

export const listCategories = async () => {
  return prisma.category.findMany({
    where: { isActive: true },
    orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
  });
};

const emitMenuUpdated = () => {
  try {
    broadcastMenuUpdated();
  } catch {
    /* socket not ready */
  }
};

const invalidateCustomerMenuCache = async () => {
  await invalidateRestaurantMenuCaches();
};

export const createCategory = async (payload: {
  nameEn: string;
  nameMy?: string;
  nameTh?: string;
  description?: string;
  orderIndex?: number;
}) => {
  const lastCategory = await prisma.category.findFirst({
    where: { isActive: true },
    orderBy: [{ orderIndex: "desc" }, { createdAt: "desc" }],
    select: { orderIndex: true },
  });

  const created = await prisma.category.create({
    data: {
      nameEn: payload.nameEn,
      nameMy: payload.nameMy ?? payload.nameEn,
      nameTh: payload.nameTh ?? payload.nameEn,
      description: payload.description ?? null,
      isActive: true,
      orderIndex: payload.orderIndex ?? (lastCategory?.orderIndex ?? -1) + 1,
    },
  });
  await invalidateCustomerMenuCache();
  emitMenuUpdated();
  return created;
};

export const updateCategory = async (
  id: string,
  payload: {
    nameEn?: string;
    nameMy?: string;
    nameTh?: string;
    description?: string;
    isActive?: boolean;
    orderIndex?: number;
  },
) => {
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Category not found");
  }

  const updated = await prisma.category.update({ where: { id }, data: payload });
  await invalidateCustomerMenuCache();
  emitMenuUpdated();
  return updated;
};

export const deleteCategory = async (id: string) => {
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Category not found");
  }

  const deleted = await prisma.category.update({
    where: { id },
    data: { isActive: false },
  });
  await invalidateCustomerMenuCache();
  emitMenuUpdated();
  return deleted;
};
