import { io, type ManagerOptions, type Socket, type SocketOptions } from "socket.io-client";
import { authStorage, SOCKET_BASE_URL } from "../api/client";

type SocketFailureHandler = (error: Error) => void;

type CustomerSocketSubscription = {
  tableId?: string | null;
  orderIds?: string[];
};

type AppSocketOptions = Omit<Partial<ManagerOptions & SocketOptions>, "auth"> & {
  label?: string;
  onUnavailable?: SocketFailureHandler;
  audience?: "staff" | "customer";
  customerSubscription?: CustomerSocketSubscription;
};

const SOCKET_RECONNECT_ATTEMPTS = import.meta.env.DEV ? 5 : 3;

const toError = (value: unknown, fallbackMessage: string) =>
  value instanceof Error ? value : new Error(fallbackMessage);

export const createAppSocket = ({
  label = "app-socket",
  onUnavailable,
  audience = "staff",
  customerSubscription,
  ...options
}: AppSocketOptions = {}) => {
  const namespace = audience === "customer" ? "/customer" : "/staff";
  const auth =
    audience === "customer"
      ? {
          tableId: customerSubscription?.tableId ?? undefined,
          orderIds: customerSubscription?.orderIds ?? [],
        }
      : { token: authStorage.getToken() };
  const socket = io(`${SOCKET_BASE_URL}${namespace}`, {
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: SOCKET_RECONNECT_ATTEMPTS,
    reconnectionDelay: 2000,
    reconnectionDelayMax: 10000,
    randomizationFactor: 0.5,
    timeout: 5000,
    transports: ["websocket", "polling"],
    auth,
    ...options,
  });

  let hasReportedFailure = false;

  const reportFailure = (error: unknown, fallbackMessage: string) => {
    if (hasReportedFailure) return;
    hasReportedFailure = true;

    const normalizedError = toError(error, fallbackMessage);
    if (import.meta.env.DEV) {
      console.warn(`[socket:${label}] ${normalizedError.message}`);
    }
    onUnavailable?.(normalizedError);
  };

  socket.on("connect", () => {
    hasReportedFailure = false;
  });

  socket.on("connect_error", (error) => {
    reportFailure(error, "Unable to connect to the realtime server.");
  });

  socket.io.on("reconnect_failed", () => {
    reportFailure(null, "Realtime connection retries were exhausted.");
  });

  socket.io.on("error", (error) => {
    reportFailure(error, "Socket manager failed.");
  });

  return socket;
};

export const destroyAppSocket = (socket: Socket) => {
  socket.removeAllListeners();
  socket.disconnect();
};
