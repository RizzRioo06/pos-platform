import type { Order } from "../../types/domain";

const STORAGE_KEY = "pos-platform.customer.sessionOrders.v2";
const LEGACY_STORAGE_KEY = "pos-platform.customer.sessionOrders.v1";
const SUBMITTED_ORDERS_KEY = "pos-platform.customer.submittedOrders.v1";
const MAX_SESSION_ORDERS = 30;
export const CUSTOMER_SESSION_ORDERS_UPDATED_EVENT = "customer-session-orders-updated";

export type CustomerSessionMode = "DINE_IN" | "TAKEAWAY" | "DELIVERY";
export type CustomerOrderSource = "TABLE" | "DELIVERY";

export interface CustomerOrderSession {
  key: string;
  mode: CustomerSessionMode;
  tableId?: string | null;
  tableName?: string | null;
  deliverySessionId?: string | null;
  source?: CustomerOrderSource;
  orders: Order[];
}

interface SessionIdentity {
  mode: CustomerSessionMode;
  tableId?: string | null;
  tableName?: string | null;
  deliverySessionId?: string | null;
  source?: CustomerOrderSource;
}

const getSessionKey = ({ mode, tableId, deliverySessionId, source }: SessionIdentity) => {
  if (mode === "DELIVERY") return `delivery:${deliverySessionId || "pending"}`;
  if (mode === "DINE_IN") return `table:${tableId || "unknown"}`;
  return source === "TABLE" ? `takeaway:table:${tableId || "unknown"}` : "takeaway:online";
};

export const getCustomerMenuPath = (identity: SessionIdentity) => {
  const { mode, tableId, source } = identity;

  if (mode === "DELIVERY") {
    return "/delivery/menu?orderMode=DELIVERY";
  }

  if (mode === "DINE_IN") {
    return `/waiter/menu?tableId=${encodeURIComponent(tableId || "unknown")}&orderMode=DINE_IN`;
  }

  if (source === "DELIVERY") {
    return "/delivery/menu?orderMode=TAKEAWAY";
  }

  return tableId
    ? `/waiter/menu?tableId=${encodeURIComponent(tableId)}&orderMode=TAKEAWAY`
    : "/waiter/menu?orderMode=TAKEAWAY";
};

export const getCustomerMenuDetailPath = (identity: SessionIdentity, itemId: string) => {
  const { mode, tableId, source } = identity;

  if (mode === "DELIVERY") {
    return `/delivery/menu/${encodeURIComponent(itemId)}?orderMode=DELIVERY`;
  }

  if (mode === "DINE_IN") {
    return `/waiter/menu/${encodeURIComponent(itemId)}?tableId=${encodeURIComponent(
      tableId || "unknown",
    )}&orderMode=DINE_IN`;
  }

  if (source === "DELIVERY") {
    return `/delivery/menu/${encodeURIComponent(itemId)}?orderMode=TAKEAWAY`;
  }

  return tableId
    ? `/waiter/menu/${encodeURIComponent(itemId)}?tableId=${encodeURIComponent(
        tableId,
      )}&orderMode=TAKEAWAY`
    : `/waiter/menu/${encodeURIComponent(itemId)}?orderMode=TAKEAWAY`;
};

const readSession = (): CustomerOrderSession | null => {
  try {
    const raw =
      window.sessionStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomerOrderSession>;
    if (!parsed.key || !parsed.mode || !Array.isArray(parsed.orders)) return null;
    return parsed as CustomerOrderSession;
  } catch {
    return null;
  }
};

const writeSession = (session: CustomerOrderSession) => {
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  window.dispatchEvent(new Event(CUSTOMER_SESSION_ORDERS_UPDATED_EVENT));
};

const readSubmittedOrders = (): Order[] => {
  try {
    const raw = window.localStorage.getItem(SUBMITTED_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Order[]) : [];
  } catch {
    return [];
  }
};

const writeSubmittedOrders = (orders: Order[]) => {
  window.localStorage.setItem(
    SUBMITTED_ORDERS_KEY,
    JSON.stringify(orders.slice(-MAX_SESSION_ORDERS)),
  );
  window.dispatchEvent(new Event(CUSTOMER_SESSION_ORDERS_UPDATED_EVENT));
};

export const rememberSubmittedOrder = (order: Order) => {
  const orders = readSubmittedOrders();
  writeSubmittedOrders([...orders.filter((entry) => entry.id !== order.id), order]);
};

const buildSession = (identity: SessionIdentity, orders: Order[]): CustomerOrderSession => ({
  key: getSessionKey(identity),
  mode: identity.mode,
  tableId: identity.tableId ?? null,
  tableName: identity.tableName ?? null,
  deliverySessionId: identity.deliverySessionId ?? null,
  source: identity.source,
  orders,
});

export const activateCustomerOrderSession = (identity: SessionIdentity): CustomerOrderSession => {
  const key = getSessionKey(identity);
  const existing = readSession();
  if (existing?.key === key) {
    const updated = buildSession(identity, existing.orders);
    writeSession(updated);
    return updated;
  }

  const session = buildSession(identity, []);
  writeSession(session);
  return session;
};

export const syncCustomerOrderSession = (identity: SessionIdentity, orders: Order[]) => {
  const session = buildSession(identity, orders.slice(-MAX_SESSION_ORDERS));
  writeSession(session);
  return session;
};

export const rememberCustomerSessionOrder = (identity: SessionIdentity, order: Order) => {
  const session = activateCustomerOrderSession(identity);
  const orders = [...session.orders.filter((entry) => entry.id !== order.id), order].slice(
    -MAX_SESSION_ORDERS,
  );
  writeSession({ ...session, orders });
  rememberSubmittedOrder(order);
};

export const getCustomerOrderSession = () => readSession();

export const getSubmittedCustomerOrders = () => readSubmittedOrders();

export const findCustomerSessionOrder = (orderId: string) =>
  readSession()?.orders.find((order) => order.id === orderId) ??
  readSubmittedOrders().find((order) => order.id === orderId) ??
  null;

export const updateCustomerSessionOrder = (order: Order) => {
  const session = readSession();
  const submittedOrders = readSubmittedOrders();
  const hasSessionOrder = session?.orders.some((entry) => entry.id === order.id) ?? false;
  const hasSubmittedOrder = submittedOrders.some((entry) => entry.id === order.id);

  if (!hasSessionOrder && !hasSubmittedOrder) return false;

  if (session && hasSessionOrder) {
    writeSession({
      ...session,
      orders: session.orders.map((entry) => (entry.id === order.id ? order : entry)),
    });
  }
  if (hasSubmittedOrder) {
    writeSubmittedOrders(submittedOrders.map((entry) => (entry.id === order.id ? order : entry)));
  }
  return true;
};

const mergeOrderStatusSnapshot = (existing: Order, snapshot: Order): Order => {
  const byItemId = new Map((snapshot.items ?? []).map((item) => [item.id, item]));

  return {
    ...existing,
    status: snapshot.status,
    ...(snapshot.updatedAt && { updatedAt: snapshot.updatedAt }),
    paymentStatus: snapshot.paymentStatus ?? existing.paymentStatus,
    ...(snapshot.grandTotal != null && {
      grandTotal: snapshot.grandTotal,
      totalAmount: Number(snapshot.grandTotal),
    }),
    ...(snapshot.discountAmount != null && { discountAmount: snapshot.discountAmount }),
    items: (existing.items ?? []).map((item) => {
      const latest = item.id && byItemId.get(item.id);
      return latest
        ? {
            ...item,
            status: latest.status ?? item.status,
            ...(latest.lineTotal != null && { lineTotal: latest.lineTotal }),
            ...(latest.discountAmount != null && { discountAmount: latest.discountAmount }),
          }
        : item;
    }),
  };
};

/**
 * Applies the lightweight public status response without replacing the complete
 * order stored in the browser.
 */
export const updateCustomerSessionOrderStatuses = (snapshot: Order) => {
  const session = readSession();
  const submittedOrders = readSubmittedOrders();
  const hasSessionOrder = session?.orders.some((entry) => entry.id === snapshot.id) ?? false;
  const hasSubmittedOrder = submittedOrders.some((entry) => entry.id === snapshot.id);

  if (!hasSessionOrder && !hasSubmittedOrder) return false;

  if (session && hasSessionOrder) {
    writeSession({
      ...session,
      orders: session.orders.map((entry) =>
        entry.id === snapshot.id ? mergeOrderStatusSnapshot(entry, snapshot) : entry,
      ),
    });
  }
  if (hasSubmittedOrder) {
    writeSubmittedOrders(
      submittedOrders.map((entry) =>
        entry.id === snapshot.id ? mergeOrderStatusSnapshot(entry, snapshot) : entry,
      ),
    );
  }
  return true;
};

export const removeCustomerSessionOrder = (orderId: string) => {
  const session = readSession();
  const submittedOrders = readSubmittedOrders();
  const sessionOrder = session?.orders.find((entry) => entry.id === orderId) ?? null;
  const submittedOrder = submittedOrders.find((entry) => entry.id === orderId) ?? null;

  if (!sessionOrder && !submittedOrder) return null;

  if (sessionOrder && session) {
    writeSession({
      ...session,
      orders: session.orders.filter((entry) => entry.id !== orderId),
    });
  }
  if (submittedOrder) {
    writeSubmittedOrders(submittedOrders.filter((entry) => entry.id !== orderId));
  }

  const removed = sessionOrder ?? submittedOrder;
  return removed;
};

/** Remove an order from the current active view while preserving its browser history. */
export const removeCustomerActiveOrder = (orderId: string) => {
  const session = readSession();
  const sessionOrder = session?.orders.find((entry) => entry.id === orderId) ?? null;
  if (!session || !sessionOrder) return null;

  writeSession({
    ...session,
    orders: session.orders.filter((entry) => entry.id !== orderId),
  });
  return sessionOrder;
};
