import type { Order } from "../../../types/domain";
import { paymentGroupKey } from "./paymentReceipt";

// Keep old links valid. A saved default affects initial navigation only.
export function orderSection(section: string | null, defaultType?: string) {
  if (section === "table") return "TABLE";
  if (section === "online") return "ONLINE";
  if (section === "takeaway") return "TAKEAWAY";
  if (defaultType === "DELIVERY") return "ONLINE";
  if (defaultType === "TAKEAWAY") return "TAKEAWAY";
  return "TABLE";
}

export const openOrdersPath = (section: "table" | "takeaway" | "online") =>
  "/admin/orders?section=" + section + "&scope=open";

export function nonTableLinks(orders: Order[]) {
  const types = [
    { section: "takeaway", label: "Counter / takeaway", type: "TAKEAWAY" },
    { section: "online", label: "Delivery", type: "DELIVERY" },
    { section: "table", label: "No table assigned", type: "DINE_IN" },
  ] as const;
  return types
    .map(({ section, label, type }) => ({
      label,
      path: openOrdersPath(section) + (type === "DINE_IN" ? "&unassigned=1" : ""),
      count: orders.filter(
        (order) =>
          isPayableOrder(order) &&
          order.orderType === type &&
          (type !== "DINE_IN" || !order.tableId),
      ).length,
    }))
    .filter((link) => link.count > 0);
}

export interface TableSession {
  key: string;
  reprintScope: string;
  tableName: string;
  customerName?: string | null;
  orderType: string;
  orders: Order[];
  payableOrders: Order[];
  paymentStatus: string;
  lastOrderTime: Date;
  paidAt?: Date | null;
  latestOrderId: string;
  allPaid: boolean;
  allCancelled: boolean;
}

export const shortId = (id: string) =>
  id.length > 12 ? `${id.slice(0, 8)}...${id.slice(-4)}` : id;

export const isPaidOrder = (order: Order) =>
  order.paymentStatus === "PAID" || order.paymentStatus === "CONFIRMED";

export const isCancelledOrder = (order: Order) => order.status === "CANCELLED";
export const isDoneOrder = (order: Order) => order.status === "COMPLETED";
export const isPendingOrder = (order: Order) => !isCancelledOrder(order) && !isDoneOrder(order);

export const isPayableOrder = (order: Order) =>
  order.status === "OPEN" && order.paymentStatus === "UNPAID";
const toValidDate = (value?: string | null) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

export const getOrderTime = (order: Order) => toValidDate(order.createdAt) ?? new Date(0);

const getPaidTime = (order: Order) => toValidDate(order.paidAt) ?? toValidDate(order.createdAt);

export const buildOrderDetailPath = (table: TableSession, order: Order) => {
  if (table.allPaid) {
    const orderIds = table.orders.map((sessionOrder) => sessionOrder.id).join(",");
    return `/admin/order-detail?orderIds=${encodeURIComponent(orderIds)}`;
  }

  if (order.orderType === "DELIVERY" && order.deliverySessionId) {
    return "/admin/order-detail?deliverySessionId=" + encodeURIComponent(order.deliverySessionId);
  }
  if (order.orderType === "DINE_IN" && order.tableId) {
    return "/admin/order-detail?tableId=" + encodeURIComponent(order.tableId);
  }
  return "/admin/order-detail?orderId=" + encodeURIComponent(order.id);
};

// Only stable identifiers can join open orders. Display labels are reusable.
function sessionKey(order: Order) {
  if (isPaidOrder(order)) return paymentGroupKey(order);
  if (order.orderType === "DINE_IN" && order.tableId) return "table:" + order.tableId;
  if (order.orderType === "DELIVERY" && order.deliverySessionId)
    return "delivery:" + order.deliverySessionId;
  return "order:" + order.id;
}

export function groupOrdersByTable(
  orders: Order[],
  includePaid: boolean,
): Record<string, TableSession> {
  const grouped: Record<string, TableSession> = {};

  for (const order of orders) {
    const paid = isPaidOrder(order);
    if (paid && !includePaid) {
      continue;
    }

    const orderType = order.orderType || "DINE_IN";
    const orderLabel = order.orderNumber || order.code || shortId(order.id);
    const key = sessionKey(order);
    const tableName =
      orderType === "DELIVERY"
        ? `Delivery ${order.deliverySessionCode || orderLabel}`
        : orderType === "TAKEAWAY"
          ? `Counter / takeaway ${orderLabel}`
          : order.table?.name ||
            (order.tableNumber ? `Table ${order.tableNumber}` : null) ||
            order.customerName ||
            "Walk-in";

    if (!grouped[key]) {
      grouped[key] = {
        key,
        // Existing devices may still have a pending review under the v1 scope.
        reprintScope: paid
          ? key
          : orderType === "DINE_IN"
            ? order.tableId || order.table?.id || order.tableNumber || "walk-in"
            : order.deliverySessionId || order.id,
        tableName,
        customerName: order.customerName || null,
        orderType,
        orders: [],
        payableOrders: [],
        paymentStatus: paid ? "PAID" : "UNPAID",
        lastOrderTime: getOrderTime(order),
        paidAt: paid ? getPaidTime(order) : null,
        latestOrderId: order.id,
        allPaid: paid,
        allCancelled: false,
      };
    }

    if (includePaid || isPayableOrder(order)) {
      grouped[key].orders.push(order);
    }

    if (isPayableOrder(order)) {
      grouped[key].payableOrders.push(order);
    }

    // Track latest order
    const orderTime = getOrderTime(order);
    if (orderTime > grouped[key].lastOrderTime) {
      grouped[key].lastOrderTime = orderTime;
      grouped[key].latestOrderId = order.id;
      grouped[key].customerName = order.customerName || grouped[key].customerName;
    }

    const paidTime = getPaidTime(order);
    if (paid && paidTime && (!grouped[key].paidAt || paidTime > grouped[key].paidAt)) {
      grouped[key].paidAt = paidTime;
    }
  }

  for (const session of Object.values(grouped)) {
    session.allCancelled =
      !session.allPaid &&
      session.orders.length > 0 &&
      session.orders.every((order) => isCancelledOrder(order));

    if (session.allCancelled) {
      session.paymentStatus = "CANCELLED";
    }
  }

  return grouped;
}

/**
 * Sort table sessions by latest order activity (newest first)
 */
export function sortTablesByActivity(sessions: Record<string, TableSession>): TableSession[] {
  const getSessionRank = (session: TableSession) => {
    if (session.paymentStatus === "UNPAID") return 0;
    if (session.paymentStatus === "CANCELLED") return 1;
    return 2;
  };

  return Object.values(sessions).sort((a, b) => {
    const rankDiff = getSessionRank(a) - getSessionRank(b);
    if (rankDiff !== 0) return rankDiff;

    const aPaid = a.paymentStatus === "PAID";
    const bPaid = b.paymentStatus === "PAID";
    const aTime = (aPaid ? a.paidAt : a.lastOrderTime) ?? a.lastOrderTime;
    const bTime = (bPaid ? b.paidAt : b.lastOrderTime) ?? b.lastOrderTime;
    return bTime.getTime() - aTime.getTime();
  });
}

export const isOnlineSession = (session: TableSession) => session.orderType === "DELIVERY";

export const isTakeawaySession = (session: TableSession) => session.orderType === "TAKEAWAY";

export const isTableSession = (session: TableSession) => session.orderType === "DINE_IN";
