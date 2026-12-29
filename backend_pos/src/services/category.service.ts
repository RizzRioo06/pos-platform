import { lockShopOrders } from "./orderLock";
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
  scheduledOnly?: boolean;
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
      scheduledOnly: payload.scheduledOnly ?? false,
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
    scheduledOnly?: boolean;
    nameEn?: string;
    nameMy?: string;
    nameTh?: string;
    description?: string;
    isActive?: boolean;
    orderIndex?: number;
  },
) => {
  const updated = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const existing = await tx.category.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new ApiError(404, "Category not found");
    return tx.category.update({ where: { id }, data: payload });
  });
  await invalidateCustomerMenuCache();
  emitMenuUpdated();
  return updated;
};

export const deleteCategory = (id: string) => updateCategory(id, { isActive: false });
