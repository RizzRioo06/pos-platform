type EntityWithId = {
  id: string;
  paymentStatus?: string;
};

type PaymentUpdate = EntityWithId & Record<string, unknown>;

const isPaymentUpdate = (value: unknown): value is PaymentUpdate =>
  Boolean(value) && typeof value === "object" && typeof (value as { id?: unknown }).id === "string";

export const applyPaymentConfirmation = <T extends EntityWithId>(
  current: T[],
  payload: unknown,
): T[] => {
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const updates = Array.isArray(record.orders)
    ? record.orders.filter(isPaymentUpdate)
    : isPaymentUpdate(payload)
      ? [payload]
      : [];
  const updateById = new Map(updates.map((order) => [order.id, order]));
  const paidIds = new Set<string>();

  if (typeof payload === "string") paidIds.add(payload);
  if (isPaymentUpdate(payload)) paidIds.add(payload.id);
  if (Array.isArray(record.orderIds)) {
    record.orderIds.forEach((orderId) => {
      if (typeof orderId === "string") paidIds.add(orderId);
    });
  }

  return current.map((order) => {
    const update = updateById.get(order.id);
    if (update) return { ...order, ...update } as T;
    return paidIds.has(order.id) ? ({ ...order, paymentStatus: "PAID" } as T) : order;
  });
};
