import { moveAward } from "./loyaltyLedger";
import { Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import type {
  customerContact,
  customerSearch,
  CustomerRef,
} from "../validators/customerProfile.validator";
import { recordAuditEvent } from "./auditLog.service";
import { lockShopOrders } from "./orderLock";
import { paidSale, orderRefunds } from "./salesReporting";

const fields = {
  id: true,
  name: true,
  phone: true,
  email: true,
  version: true,
  isActive: true,
} as const;
const linkFields = { id: true, customer: { select: fields } } as const;
const pageSize = 20;
const staleProfile = () =>
  new ApiError(409, "Customer changed or is unavailable. Refresh and select the profile again.");

export async function searchCustomers({
  search,
  archived,
  cursor,
}: z.infer<typeof customerSearch>) {
  // Escape SQL pattern characters so a literal underscore in an email stays literal.
  const literal = search.replace(/[\\%_]/g, "\\$&");
  const phone = /^[+() .0-9-]+$/.test(search) ? search.replace(/\D/g, "") : "";
  const rows = await prisma.customerProfile.findMany({
    select: fields,
    where: {
      isActive: !archived,
      ...(search
        ? {
            OR: [
              { name: { contains: literal, mode: "insensitive" } },
              { email: { contains: literal, mode: "insensitive" } },
              ...(phone ? [{ phoneKey: { contains: phone } }] : []),
            ],
          }
        : {}),
    },
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: pageSize + 1,
  });
  return {
    customers: rows.slice(0, pageSize),
    nextCursor: rows.length > pageSize ? rows[pageSize - 1]!.id : null,
  };
}

export async function saveCustomer(
  contact: z.infer<typeof customerContact>,
  actorId: string,
  edit?: CustomerRef & { isActive: boolean },
) {
  const data = { ...contact, phoneKey: contact.phone?.replace(/\D/g, "") ?? null };
  try {
    return await prisma.$transaction(async (tx) => {
      await lockShopOrders(tx);
      const previous = edit
        ? await tx.customerProfile.findUnique({
            where: { id: edit.id },
            select: { version: true, isActive: true },
          })
        : null;
      if (edit && previous?.version !== edit.version) throw staleProfile();
      const customer = edit
        ? await tx.customerProfile.update({
            where: { id: edit.id, version: edit.version },
            data: { ...data, isActive: edit.isActive, version: { increment: 1 } },
            select: fields,
          })
        : await tx.customerProfile.create({ data, select: fields });
      const action = !previous
        ? "CREATED"
        : previous.isActive === customer.isActive
          ? "UPDATED"
          : customer.isActive
            ? "RESTORED"
            : "ARCHIVED";
      await recordAuditEvent(tx, actorId, customer.id, { entityType: "Customer", action });
      return customer;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      throw new ApiError(
        409,
        "That phone or email is already saved. Check active and archived customers.",
      );
    throw error;
  }
}

export async function orderCustomer(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { customerLink: { select: linkFields } },
  });
  if (!order) throw new ApiError(404, "Order not found");
  return order.customerLink;
}

// The caller holds the shop lock, including when called inside manual order creation.
export async function linkCustomer(
  tx: Prisma.TransactionClient,
  orderId: string,
  customer: CustomerRef,
  actorId: string,
) {
  const active = await tx.customerProfile.findUnique({
    where: { ...customer, isActive: true },
    select: { id: true },
  });
  if (!active) throw staleProfile();
  const link = await tx.customerOrder.create({
    data: { orderId, customerId: customer.id },
    select: linkFields,
  });
  await recordAuditEvent(tx, actorId, customer.id, {
    entityType: "Customer",
    action: "ORDER_LINKED",
    details: { orderId },
  });
  return link;
}

export function assignCustomer(
  orderId: string,
  expectedLinkId: string | null,
  customer: CustomerRef | null,
  actorId: string,
) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { customerLink: true },
    });
    if (!order) throw new ApiError(404, "Order not found");
    const current = order.customerLink;
    if ((current?.id ?? null) !== expectedLinkId)
      throw new ApiError(409, "Order link changed. Refresh before editing.");
    if (current) {
      await tx.customerOrder.delete({ where: { id: current.id } });
      await recordAuditEvent(tx, actorId, current.customerId, {
        entityType: "Customer",
        action: "ORDER_UNLINKED",
        details: { orderId },
      });
    }
    await moveAward(tx, orderId, customer?.id ?? null, actorId);
    return customer ? linkCustomer(tx, orderId, customer, actorId) : null;
  });
}

type Purchase = {
  id: string;
  orderNumber: string;
  orderType: string;
  purchasedAt: Date;
  total: string;
  discount: string;
  refund: string;
  sharedRefund: boolean;
};
type Summary = { orders: number; gross: string; lastPurchase: Date | null };
export function customerHistory(id: string, cursor?: string) {
  return prisma.$transaction(
    async (tx) => {
      const customer = await tx.customerProfile.findUnique({ where: { id }, select: fields });
      if (!customer) throw new ApiError(404, "Customer not found");
      const sales = Prisma.sql`FROM "CustomerOrder" c JOIN "Order" o ON o.id=c."orderId"
      WHERE c."customerId"=${id}::uuid AND ${paidSale}`;
      const date = Prisma.sql`COALESCE(o."paidAt",o."createdAt")`;
      const [summary] = await tx.$queryRaw<
        Summary[]
      >`SELECT COUNT(*)::int AS orders,COALESCE(SUM(o."grandTotal"),0)::text AS gross,
       MAX(${date}) AS "lastPurchase" ${sales}`;
      const boundary = cursor
        ? Prisma.sql`AND (${date}, o.id) < (SELECT ${date},o.id ${sales} AND o.id=${cursor}::uuid)`
        : Prisma.empty;
      // A shared tender has one anchor order, which does not identify the recipient of a refund.
      const rows = await tx.$queryRaw<Purchase[]>`
      WITH purchases AS (
        SELECT o.id,o."orderNumber",o."orderType",${date} AS "purchasedAt",o."grandTotal"::text AS total,
          o."discountAmount"::text AS discount,o."splitBillId"
        ${sales} ${boundary} ORDER BY ${date} DESC,o.id DESC LIMIT ${pageSize + 1}
      )
      SELECT o.id,o."orderNumber",o."orderType",o."purchasedAt",o.total,o.discount,
        (refunds.individual + CASE WHEN refunds.shared THEN 0 ELSE refunds.split END)::text AS refund,
        (refunds.shared AND refunds.split>0) AS "sharedRefund"
      FROM purchases o ${orderRefunds} ORDER BY o."purchasedAt" DESC,o.id DESC`;
      const page = rows.slice(0, pageSize);
      const items = await tx.orderItem.findMany({
        where: { orderId: { in: page.map((p) => p.id) }, status: "ACTIVE" },
        select: {
          orderId: true,
          soldNameEn: true,
          soldNameMy: true,
          soldNameTh: true,
          manualName: true,
          soldSku: true,
          quantity: true,
          lineTotal: true,
          menuItem: { select: { nameEn: true } },
          returns: { select: { quantity: true, replacementSku: true } },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return {
        customer,
        summary,
        purchases: page.map((p) => ({
          ...p,
          items: items
            .filter((i) => i.orderId === p.id)
            .map((i) => ({
              name:
                i.soldNameEn ||
                i.soldNameMy ||
                i.soldNameTh ||
                i.manualName ||
                i.menuItem?.nameEn ||
                "Item",
              sku: i.soldSku,
              quantity: i.quantity,
              total: i.lineTotal,
              returns: i.returns,
            })),
        })),
        nextCursor: rows.length > pageSize ? page[pageSize - 1]!.id : null,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
