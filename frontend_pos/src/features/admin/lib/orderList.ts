import type { Order } from "../../../types/domain";
import {
  getOrderTime,
  groupOrdersByTable,
  isDoneOrder,
  isPaidOrder,
  isPayableOrder,
  isPendingOrder,
  isOnlineSession,
  isTakeawaySession,
  isTableSession,
  sortTablesByActivity,
  type TableSession,
} from "./orderSessions";

export type PaymentFilter = "all" | "paid" | "unpaid";
export type OrderStatusFilter = "all" | "pending" | "done";

type Filters = {
  payment: PaymentFilter;
  status: OrderStatusFilter;
  allOpen: boolean;
  unassignedOnly: boolean;
};

export function listOrderSections(orders: Order[], filters: Filters) {
  const { payment, status, allOpen, unassignedOnly } = filters;
  const includePaid = !allOpen && payment !== "unpaid";
  const filtered = orders.filter((order) => {
    if (allOpen) return isPayableOrder(order);
    if (payment === "paid" && !isPaidOrder(order)) return false;
    if (payment === "unpaid" && isPaidOrder(order)) return false;
    if (status === "done") return isDoneOrder(order);
    if (status === "pending") return isPendingOrder(order);
    return true;
  });
  const grouped = groupOrdersByTable(filtered, includePaid);
  const sections: Record<"TABLE" | "TAKEAWAY" | "ONLINE", TableSession[]> = {
    TABLE: [],
    TAKEAWAY: [],
    ONLINE: [],
  };
  let hasOrders = false;
  for (const session of sortTablesByActivity(grouped)) {
    if (!includePaid && !session.payableOrders.length) continue;
    // Keep the other tabs reachable if the last unassigned order is settled.
    hasOrders = true;
    if (isTableSession(session)) {
      if (!unassignedOnly || !session.orders[0]?.tableId) sections.TABLE.push(session);
    } else if (isTakeawaySession(session)) sections.TAKEAWAY.push(session);
    else if (isOnlineSession(session)) sections.ONLINE.push(session);
  }
  return { sections, hasOrders };
}

const NAME_SEARCH_WINDOW_MS = 15 * 60 * 1000;

// Codes stay searchable. A new order in a shared session must not extend
// the name search window for earlier customers.
export function searchOrderSessions(sessions: TableSession[], search: string, now: number) {
  const query = search.trim().toLowerCase();
  if (!query) return sessions;
  const contains = (value?: string | null) => value?.toLowerCase().includes(query);
  return sessions.filter(
    (session) =>
      contains(session.tableName) ||
      contains(session.key) ||
      session.orders.some(
        (order) =>
          contains(order.orderNumber) ||
          contains(order.code) ||
          contains(order.deliverySessionCode) ||
          contains(order.deliverySessionId) ||
          (now - getOrderTime(order).getTime() <= NAME_SEARCH_WINDOW_MS &&
            contains(order.customerName)),
      ),
  );
}

const SESSIONS_PER_PAGE = 15;
const MAX_BUTTONS = 7;

export function orderSessionPage(sessions: TableSession[], requestedPage: number) {
  const totalSessionPages = Math.max(1, Math.ceil(sessions.length / SESSIONS_PER_PAGE));
  const safeSessionPage = Math.max(1, Math.min(requestedPage, totalSessionPages));
  const offset = (safeSessionPage - 1) * SESSIONS_PER_PAGE;
  const count = Math.min(MAX_BUTTONS, totalSessionPages);
  const firstButton = Math.max(
    1,
    Math.min(safeSessionPage - Math.floor(count / 2), totalSessionPages - count + 1),
  );
  return {
    safeSessionPage,
    totalSessionPages,
    paginatedVisibleOrderGroups: sessions.slice(offset, offset + SESSIONS_PER_PAGE),
    visibleSessionStart: sessions.length ? offset + 1 : 0,
    visibleSessionEnd: Math.min(offset + SESSIONS_PER_PAGE, sessions.length),
    paginationPages: Array.from({ length: count }, (_, index) => firstButton + index),
  };
}
