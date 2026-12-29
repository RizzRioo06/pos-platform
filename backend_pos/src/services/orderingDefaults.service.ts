import type { Prisma } from "@prisma/client";
import { orderingSchema, type OrderingSettings } from "../validators/settings.validator";
import { prisma } from "../config/prisma";
import { DEFAULT_ORDERING, DEFAULT_SHOP_PROFILE } from "../config/shopDefaults";
import { ApiError } from "../utils/errors";
import { recordAuditEvent } from "./auditLog.service";
import { lockShopOrders } from "./orderLock";

const where = { id: DEFAULT_SHOP_PROFILE.id };
const select = {
  orderingVersion: true,
  stockedProductDefault: true,
  tableOrdering: true,
  automaticKitchen: true,
  printReceiptByDefault: true,
  acceptCash: true,
  acceptPromptPay: true,
  defaultOrderType: true,
  opensAt: true,
  closesAt: true,
  defaultDeliveryFee: true,
  defaultBoxFee: true,
} as const;

function effectiveSettings(row: Prisma.ShopSettingsGetPayload<{ select: typeof select }> | null) {
  return {
    version: row?.orderingVersion ?? 0,
    stockedProductDefault: row?.stockedProductDefault ?? DEFAULT_ORDERING.stockedProductDefault,
    tableOrdering: row?.tableOrdering ?? DEFAULT_ORDERING.tableOrdering,
    automaticKitchen: row?.automaticKitchen ?? DEFAULT_ORDERING.automaticKitchen,
    printReceiptByDefault: row?.printReceiptByDefault ?? DEFAULT_ORDERING.printReceiptByDefault,
    acceptCash: row?.acceptCash ?? DEFAULT_ORDERING.acceptCash,
    acceptPromptPay: row?.acceptPromptPay ?? DEFAULT_ORDERING.acceptPromptPay,
    defaultOrderType: row?.defaultOrderType ?? DEFAULT_ORDERING.defaultOrderType,
    opensAt: row?.opensAt ?? DEFAULT_ORDERING.opensAt,
    closesAt: row?.closesAt ?? DEFAULT_ORDERING.closesAt,
    defaultDeliveryFee: row?.defaultDeliveryFee?.toNumber() ?? DEFAULT_ORDERING.defaultDeliveryFee,
    defaultBoxFee: row?.defaultBoxFee?.toNumber() ?? DEFAULT_ORDERING.defaultBoxFee,
  };
}

export async function getOrderingSettings(db: Prisma.TransactionClient = prisma) {
  return effectiveSettings(await db.shopSettings.findUnique({ where, select }));
}

// Read both revisions in the same query. Never return a raw JSON column to the client.
export async function getAdminOrderingSettings() {
  const row = await prisma.shopSettings.findUnique({
    where,
    select: { ...select, previousOrdering: true },
  });
  const settings = effectiveSettings(row);
  const previous = orderingSchema.safeParse(row?.previousOrdering);
  return {
    settings,
    previousSettings:
      previous.success && previous.data.version + 1 === settings.version ? previous.data : null,
  };
}

export function saveOrderingSettings(input: OrderingSettings, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const current = await getOrderingSettings(tx);
    // Legacy clients omit the new preferences. Preserve the locked row's values.
    const { version, ...values } = {
      ...input,
      stockedProductDefault: input.stockedProductDefault ?? current.stockedProductDefault,
      tableOrdering: input.tableOrdering ?? current.tableOrdering,
      automaticKitchen: input.automaticKitchen ?? current.automaticKitchen,
      printReceiptByDefault: input.printReceiptByDefault ?? current.printReceiptByDefault,
      acceptCash: input.acceptCash ?? current.acceptCash,
      acceptPromptPay: input.acceptPromptPay ?? current.acceptPromptPay,
    };
    if (version !== current.version)
      throw new ApiError(
        409,
        "Another administrator changed ordering settings. Reload to review them.",
        [],
        { code: "ORDERING_CHANGED" },
      );
    if (!values.tableOrdering && values.defaultOrderType === "DINE_IN")
      throw new ApiError(
        400,
        "Choose a counter or delivery default before turning off table orders.",
      );
    if (!values.acceptCash && !values.acceptPromptPay)
      throw new ApiError(400, "Keep at least one staff payment method available.");
    if (
      (values.acceptCash !== current.acceptCash ||
        values.acceptPromptPay !== current.acceptPromptPay) &&
      (await tx.order.findFirst({
        where: { splitBillId: { not: null }, paymentStatus: "UNPAID", status: "OPEN" },
        select: { id: true },
      }))
    )
      throw new ApiError(
        409,
        "Finish outstanding split payments before changing staff payment methods.",
      );
    const fields = (Object.keys(values) as Array<keyof typeof values>).filter(
      (key) => values[key] !== current[key],
    );
    if (!fields.length) return current;
    const data = { ...values, previousOrdering: current, orderingVersion: version + 1 };
    await tx.shopSettings.upsert({ where, create: { ...where, ...data }, update: data, select });
    await recordAuditEvent(tx, actorId, where.id, {
      entityType: "ShopSettings",
      action: "ORDERING_UPDATED",
      details: { version: version + 1, fields },
    });
    return { ...values, version: version + 1 };
  });
}

// A session is charged once. Never send its orders, address or customer details to the quote endpoint.
export async function deliveryFeeForSession(
  db: Prisma.TransactionClient,
  sessionId: string | null,
  fee: number,
) {
  if (!sessionId || fee === 0) return fee;
  const charged = await db.order.findFirst({
    where: {
      orderType: "DELIVERY",
      deliverySessionId: sessionId,
      status: { not: "CANCELLED" },
      paymentStatus: "UNPAID",
      deliveryFee: { gt: 0 },
    },
    select: { id: true },
  });
  if (charged) return 0;
  // A customer can settle just the fee-bearing order while the rest of the
  // delivery is still open. A subsequent order must not collect the fee twice.
  const paidOnline = await db.order.findFirst({
    where: {
      orderType: "DELIVERY",
      deliverySessionId: sessionId,
      status: { not: "CANCELLED" },
      paymentStatus: "PAID",
      deliveryFee: { gt: 0 },
      stripePayments: { some: { paidAt: { not: null } } },
    },
    select: { id: true },
  });
  if (
    paidOnline &&
    (await db.order.findFirst({
      where: {
        orderType: "DELIVERY",
        deliverySessionId: sessionId,
        status: "OPEN",
        paymentStatus: "UNPAID",
      },
      select: { id: true },
    }))
  )
    return 0;
  return fee;
}

export async function getDeliveryQuote(sessionId?: string) {
  const settings = await getOrderingSettings();
  const deliveryFee = await deliveryFeeForSession(
    prisma,
    sessionId ?? null,
    settings.defaultDeliveryFee,
  );
  return { deliveryFee };
}

export async function staffCheckoutRules(tx: Prisma.TransactionClient) {
  const { acceptCash, acceptPromptPay, printReceiptByDefault } = await getOrderingSettings(tx);
  return { acceptCash, acceptPromptPay, printReceiptByDefault };
}

// Called inside the collection transaction after taking the shop lock.
// Refunds, corrections and verified online provider callbacks are independent.
export async function assertStaffTender(
  tx: Prisma.TransactionClient,
  method: "CASH" | "PROMPTPAY",
) {
  const rules = await staffCheckoutRules(tx);
  if (!(method === "CASH" ? rules.acceptCash : rules.acceptPromptPay))
    throw new ApiError(409, "This payment method is no longer available. Refresh the bill.", [], {
      code: "PAYMENT_GROUP_CHANGED",
    });
}
