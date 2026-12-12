import type { Server as HttpServer } from "http";
import { Server, type Socket } from "socket.io";
import { env } from "./config/env";
import { verifyToken } from "./utils/jwt";
import { workspaceGatewayAllowed } from "./demo/workspaceLease";

let io: Server | null = null;

export const STAFF_SOCKET_NAMESPACE = "/staff";
export const CUSTOMER_SOCKET_NAMESPACE = "/customer";
export const CUSTOMER_SUBSCRIBE_EVENT = "customer:subscribe";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_CUSTOMER_ORDER_ROOMS = 50;

type CustomerSubscription = {
  tableId?: unknown;
  orderIds?: unknown;
};

type RealtimeOrder = {
  id?: unknown;
  tableId?: unknown;
};

type RealtimePaymentConfirmation = {
  orderIds?: unknown;
  orders?: unknown;
};

const getCorsOrigin = () => env.CORS_ORIGIN.split(",");

const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_PATTERN.test(value);

export const getCustomerSubscriptionRooms = (subscription: CustomerSubscription): string[] => {
  const rooms = new Set<string>();

  if (isUuid(subscription.tableId)) {
    rooms.add(`table:${subscription.tableId}`);
  }

  if (Array.isArray(subscription.orderIds)) {
    subscription.orderIds
      .slice(0, MAX_CUSTOMER_ORDER_ROOMS)
      .filter(isUuid)
      .forEach((orderId) => rooms.add(`order:${orderId}`));
  }

  return [...rooms];
};

export const getCustomerOrderSignal = (order: RealtimeOrder) => ({
  orderId: isUuid(order.id) ? order.id : null,
});

const getPaymentOrders = (payment: RealtimePaymentConfirmation): RealtimeOrder[] =>
  Array.isArray(payment.orders)
    ? payment.orders.filter(
        (order): order is RealtimeOrder => Boolean(order) && typeof order === "object",
      )
    : [];

export const getCustomerPaymentSignal = (payment: RealtimePaymentConfirmation) => ({
  orderIds: getPaymentOrders(payment)
    .map((order) => order.id)
    .filter(isUuid),
});

export const getStaffSocketIdentity = (token: unknown) => {
  if (typeof token !== "string" || token.trim().length === 0) {
    throw new Error("Authentication required");
  }

  const payload = verifyToken(token.trim());
  if (!payload.sub || !payload.role) {
    throw new Error("Invalid token payload");
  }

  return { id: payload.sub, role: payload.role };
};

const subscribeCustomer = async (socket: Socket, subscription: CustomerSubscription) => {
  const subscriptionVersion = Number(socket.data.customerSubscriptionVersion ?? 0) + 1;
  socket.data.customerSubscriptionVersion = subscriptionVersion;
  const rooms = getCustomerSubscriptionRooms(subscription);
  const previousRooms = [...socket.rooms].filter((room) => room !== socket.id);
  await Promise.all(previousRooms.map((room) => socket.leave(room)));
  if (socket.data.customerSubscriptionVersion !== subscriptionVersion) return;
  await socket.join(rooms);
};

const authenticateStaffSocket = (socket: Socket, next: (error?: Error) => void) => {
  try {
    socket.data.user = getStaffSocketIdentity(socket.handshake.auth?.token);
    next();
  } catch {
    next(new Error("Invalid or expired token"));
  }
};

export const initSocket = (httpServer: HttpServer) => {
  io = new Server(httpServer, {
    allowRequest: (req, done) =>
      done(null, workspaceGatewayAllowed(req.headers["x-pos-workspace-gateway"])),
    cors: {
      origin: getCorsOrigin(),
      credentials: true,
    },
    transports: ["websocket", "polling"],
  });

  const staff = io.of(STAFF_SOCKET_NAMESPACE);
  staff.use(authenticateStaffSocket);
  staff.on("connection", (socket) => {
    socket.emit("connected", { id: socket.id });
  });

  const customer = io.of(CUSTOMER_SOCKET_NAMESPACE);
  customer.on("connection", (socket) => {
    void subscribeCustomer(socket, socket.handshake.auth ?? {});
    socket.on(CUSTOMER_SUBSCRIBE_EVENT, (subscription: CustomerSubscription = {}) => {
      void subscribeCustomer(socket, subscription);
    });
    socket.emit("connected", { id: socket.id });
  });

  return io;
};

export const getIo = () => {
  if (!io) {
    throw new Error("Socket.io not initialized");
  }
  return io;
};

export const emitStaffEvent = (event: string, payload: unknown) => {
  getIo().of(STAFF_SOCKET_NAMESPACE).emit(event, payload);
};

export const emitMenuUpdated = (payload: Record<string, unknown> = {}) => {
  emitStaffEvent("menu-updated", payload);
  getIo().of(CUSTOMER_SOCKET_NAMESPACE).emit("menu-updated", payload);
};

const emitCustomerOrderSignal = (event: string, order: RealtimeOrder) => {
  if (!isUuid(order.id)) return;

  const rooms = [`order:${order.id}`];
  if (isUuid(order.tableId)) {
    rooms.push(`table:${order.tableId}`);
  }

  getIo().of(CUSTOMER_SOCKET_NAMESPACE).to(rooms).emit(event, getCustomerOrderSignal(order));
};

export const emitOrderCreated = (order: RealtimeOrder) => {
  emitStaffEvent("order-created", order);
  emitCustomerOrderSignal("order-created", order);
};

export const emitOrderUpdated = (order: RealtimeOrder) => {
  emitStaffEvent("order-updated", order);
  emitCustomerOrderSignal("order-updated", order);
};

export const emitOrderDeleted = (order: RealtimeOrder) => {
  emitStaffEvent("order-deleted", order);
  emitCustomerOrderSignal("order-deleted", order);
};

export const emitPaymentConfirmed = (payment: RealtimePaymentConfirmation) => {
  emitStaffEvent("payment-confirmed", payment);

  const rooms = new Set<string>();
  for (const order of getPaymentOrders(payment)) {
    if (isUuid(order.id)) rooms.add(`order:${order.id}`);
    if (isUuid(order.tableId)) rooms.add(`table:${order.tableId}`);
  }

  if (rooms.size > 0) {
    getIo()
      .of(CUSTOMER_SOCKET_NAMESPACE)
      .to([...rooms])
      .emit("payment-confirmed", getCustomerPaymentSignal(payment));
  }
};
