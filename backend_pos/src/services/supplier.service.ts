import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { lockShopOrders } from "./orderLock";
import { recordAuditEvent } from "./auditLog.service";

const fields = {
  id: true,
  name: true,
  phone: true,
  email: true,
  isActive: true,
  version: true,
} as const;
type Contact = { name: string; phone: string | null; email: string | null };
type SupplierEdit = { id: string; version: number; isActive: boolean };
export const listSuppliers = () =>
  prisma.supplier.findMany({ select: fields, orderBy: [{ isActive: "desc" }, { nameKey: "asc" }] });

export async function saveSupplier(contact: Contact, actorId: string, edit?: SupplierEdit) {
  const data = {
    ...contact,
    nameKey: contact.name.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " "),
  };
  try {
    return await prisma.$transaction(async (tx) => {
      await lockShopOrders(tx);
      const supplier = edit
        ? await tx.supplier.update({
            where: { id: edit.id, version: edit.version },
            data: { ...data, isActive: edit.isActive, version: { increment: 1 } },
            select: fields,
          })
        : await tx.supplier.create({ data, select: fields });
      await recordAuditEvent(tx, actorId, supplier.id, {
        entityType: "Supplier",
        action: edit ? "UPDATED" : "CREATED",
        details: { version: supplier.version, isActive: supplier.isActive },
      });
      return supplier;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002")
        throw new ApiError(409, "Supplier name already used. Check active and archived suppliers.");
      if (error.code === "P2025")
        throw new ApiError(409, "Supplier changed. Refresh before editing again.");
    }
    throw error;
  }
}

export async function listProductReceipts(filter: {
  supplierId?: string | undefined;
  cursor?: string | undefined;
}) {
  const pageSize = 25;
  const rows = await prisma.productReceipt.findMany({
    where: filter.supplierId ? { supplierId: filter.supplierId } : {},
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(filter.cursor ? { cursor: { id: filter.cursor }, skip: 1 } : {}),
    take: pageSize + 1,
    select: {
      id: true,
      reference: true,
      createdAt: true,
      itemName: true,
      sku: true,
      quantity: true,
      supplierName: true,
      unitCost: true,
    },
  });
  const receipts = rows
    .slice(0, pageSize)
    .map((row) => ({
      ...row,
      unitCost: row.unitCost?.toFixed(2) ?? null,
      totalCost: row.unitCost?.times(row.quantity).toFixed(2) ?? null,
    }));
  return { receipts, nextCursor: rows.length > pageSize ? receipts[pageSize - 1]!.id : null };
}
