import type { Order } from "../../types/domain";

const ALERTS_KEY = "pos-platform.customer.orderCancellationAlerts.v1";
const ALERTS_UPDATED_EVENT = "customer-cancellation-alerts-updated";
const MAX_ALERTS = 5;

export interface CancellationAlert {
  id: string;
  message: string;
  createdAt: number;
}

export const getOrderLabel = (order: Pick<Order, "id" | "orderNumber" | "code">) =>
  order.orderNumber || order.code || order.id.slice(0, 8);

export const getItemName = (item: NonNullable<Order["items"]>[number]) =>
  item.menuItem?.nameEn || item.manualName || item.name || "This item";

export const getNewlyCancelledItems = (previous: Order | null, next: Order) => {
  const previousItems = new Map((previous?.items ?? []).map((item) => [item.id, item]));
  return (next.items ?? []).filter((item) => {
    if (!item.id || item.status !== "CANCELLED") return false;
    return previousItems.get(item.id)?.status !== "CANCELLED";
  });
};

export const isCancelledOrder = (order?: Pick<Order, "status"> | null) =>
  order?.status === "CANCELLED";

export const readCancellationAlerts = (): CancellationAlert[] => {
  try {
    const raw = window.localStorage.getItem(ALERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CancellationAlert[]) : [];
  } catch {
    return [];
  }
};

const writeCancellationAlerts = (alerts: CancellationAlert[]) => {
  window.localStorage.setItem(ALERTS_KEY, JSON.stringify(alerts.slice(-MAX_ALERTS)));
  window.dispatchEvent(new Event(ALERTS_UPDATED_EVENT));
};

const appendAlert = (alert: CancellationAlert) => {
  const currentAlerts = readCancellationAlerts();
  if (currentAlerts.some((entry) => entry.id === alert.id)) return;
  writeCancellationAlerts([...currentAlerts, alert]);
};

export const dismissCancellationAlert = (id: string) => {
  writeCancellationAlerts(readCancellationAlerts().filter((alert) => alert.id !== id));
};

export const queueWholeOrderCancellationAlert = (order: Pick<Order, "id" | "orderNumber" | "code">) => {
  const message = `Order ${getOrderLabel(order)} was cancelled by the restaurant.`;
  appendAlert({
    id: `order:${order.id}:cancelled`,
    message,
    createdAt: Date.now(),
  });

  window.dispatchEvent(
    new CustomEvent("customer-order-cancelled", {
      detail: {
        orderId: order.id,
        message,
      },
    }),
  );
};

export const queueCancelledItemsAlert = (
  order: Pick<Order, "id">,
  cancelledItems: NonNullable<Order["items"]>,
) => {
  if (cancelledItems.length === 0) return;

  const itemNames = cancelledItems.map(getItemName);
  const namesPreview = itemNames.slice(0, 2).join(", ");
  const extraCount = itemNames.length - 2;
  const message =
    itemNames.length === 1
      ? `${itemNames[0]} is currently out of stock and was removed from your order.`
      : `${namesPreview}${extraCount > 0 ? ` and ${extraCount} more item${extraCount > 1 ? "s" : ""}` : ""} are currently out of stock and were removed from your order.`;

  appendAlert({
    id: `order:${order.id}:items:${cancelledItems.map((item) => item.id).join("-")}`,
    message,
    createdAt: Date.now(),
  });
};

export const CUSTOMER_CANCELLATION_ALERTS_UPDATED_EVENT = ALERTS_UPDATED_EVENT;
