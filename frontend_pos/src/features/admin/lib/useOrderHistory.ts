import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { listOrders } from "../../../api/orderApi";
import { createAppSocket, destroyAppSocket } from "../../../lib/socket";
import { applyPaymentConfirmation } from "../../../lib/paymentSocket";
import type { Order } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";
import { isPaidOrder, isPayableOrder } from "./orderSessions";
import { shopDate } from "./shopDay";

type Change = (rows: Order[]) => Order[];

export function isOrder(value: unknown): value is Order {
  return (
    typeof value === "object" && value !== null && "id" in value && typeof value.id === "string"
  );
}

export function mergeOrder(rows: Order[], incoming: Order, created: boolean): Order[] {
  const index = rows.findIndex((row) => row.id === incoming.id);
  const saved = rows[index];
  if (!saved) return created ? [incoming, ...rows] : rows;
  // A delayed creation or older update must never undo settlement.
  if (
    created ||
    (isPaidOrder(saved) && incoming.paymentStatus === "UNPAID") ||
    (saved.updatedAt &&
      incoming.updatedAt &&
      Date.parse(saved.updatedAt) > Date.parse(incoming.updatedAt))
  )
    return rows;
  const next = rows.slice();
  next[index] = { ...saved, ...incoming };
  return next;
}

// While a paged snapshot is in flight, replay live changes over the completed
// snapshot. Replacing the queue also invalidates an earlier date or retry.
export function useOrderSnapshot(fetchRows: () => Promise<Order[]>, enabled = true) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setError] = useState("");
  const pending = useRef<Change[] | null>(null);
  const apply = useCallback((change: Change) => {
    if (pending.current) pending.current.push(change);
    else setOrders(change);
  }, []);
  const recordPayment = useCallback(
    (payment: unknown) => {
      apply((rows) => applyPaymentConfirmation(rows, payment));
    },
    [apply],
  );

  const loadOrders = useCallback(
    async (background = false) => {
      if (!enabled) return;
      const changes: Change[] = [];
      pending.current = changes;
      if (!background) {
        setLoading(true);
        setError("");
      }
      try {
        const rows = await fetchRows();
        if (pending.current !== changes) return;
        setError("");
        setOrders(changes.reduce((snapshot, change) => change(snapshot), rows));
      } catch (error) {
        if (pending.current !== changes) return;
        setOrders([]);
        setError(getErrorMessage(error, "Unable to load orders"));
      } finally {
        if (pending.current === changes) {
          pending.current = null;
          setLoading(false);
        }
      }
    },
    [enabled, fetchRows],
  );

  useEffect(() => {
    void loadOrders();
    return () => {
      pending.current = null;
    };
  }, [loadOrders]);

  return { orders, loading, loadError, loadOrders, apply, recordPayment };
}

// Socket events are not a replay log. After a gap, replace local estimates
// with a fresh snapshot and replay only events received during that read.
export function connectOrderFeed(socket: ReturnType<typeof createAppSocket>, refresh: () => void) {
  let interrupted = false;
  const markInterrupted = () => {
    interrupted = true;
  };
  socket.on("disconnect", markInterrupted);
  socket.on("connect_error", markInterrupted);
  socket.on("connect", () => {
    if (interrupted) refresh();
    interrupted = false;
  });
  const online = () => {
    // HTTP can recover even if the websocket transport remains unavailable.
    refresh();
    if (!socket.connected) socket.connect();
  };
  const focus = () => {
    if (interrupted && !socket.connected) online();
  };
  window.addEventListener("online", online);
  window.addEventListener("focus", focus);
  socket.connect();
  return () => {
    window.removeEventListener("online", online);
    window.removeEventListener("focus", focus);
    destroyAppSocket(socket);
  };
}

export function useOrderHistory(day: string, timeZone?: string, allOpen = false) {
  const fetchHistory = useCallback(
    () =>
      allOpen
        ? listOrders({ status: "OPEN", paymentStatus: "UNPAID", limit: 200 })
        : listOrders({ shopDay: day, limit: 200 }),
    [day, allOpen],
  );
  const { orders, loading, loadError, loadOrders, apply, recordPayment } = useOrderSnapshot(
    fetchHistory,
    Boolean(day && timeZone),
  );

  useEffect(() => {
    if (!timeZone || !day) return;
    const socket = createAppSocket({
      label: "admin-orders",
      onUnavailable: () =>
        toast.error("Live order updates are unavailable. Manual refresh still works."),
    });
    socket.on("order-created", (payload: unknown) => {
      if (!isOrder(payload) || !payload.createdAt) return;
      const created = new Date(payload.createdAt);
      if (Number.isFinite(created.getTime()) && (allOpen || shopDate(created, timeZone) === day))
        apply((rows) => mergeOrder(rows, payload, true));
      toast.success("New order received");
    });
    socket.on("order-updated", (payload: unknown) => {
      if (!isOrder(payload)) return;
      // A reopened order may have been absent from the unpaid snapshot.
      const reopened =
        allOpen &&
        isPayableOrder(payload) &&
        payload.orderType &&
        payload.createdAt &&
        Number.isFinite(Date.parse(payload.createdAt));
      apply((rows) => {
        if (reopened && !rows.some((row) => row.id === payload.id)) return [payload, ...rows];
        return mergeOrder(rows, payload, false);
      });
      toast.success("Order updated");
    });
    socket.on("payment-confirmed", (payload: unknown) => {
      if (!payload) return;
      recordPayment(payload);
      toast.success("Payment confirmed");
    });
    return connectOrderFeed(socket, loadOrders);
  }, [apply, day, timeZone, recordPayment, allOpen, loadOrders]);

  return { orders, loading, loadError, loadOrders, recordPayment };
}

const fetchTableOrders = () =>
  listOrders({ view: "tableSummary", status: "OPEN", paymentStatus: "UNPAID", limit: 200 });

// A split collection can affect several orders. Coalesce bursts and allow
// at most one follow-up read while a summary request is in flight.
export function useTableOrders() {
  const { orders, loading, loadError, loadOrders } = useOrderSnapshot(fetchTableOrders);
  useEffect(() => {
    const socket = createAppSocket({
      label: "admin-tables",
      onUnavailable: () =>
        toast.error("Live table updates unavailable. Refresh to check balances."),
    });
    let active = true;
    let timer: number | undefined;
    let running = false;
    let dirty = false;
    const schedule = () => {
      if (!active) return;
      dirty = true;
      if (running || timer !== undefined) return;
      timer = window.setTimeout(async () => {
        timer = undefined;
        running = true;
        dirty = false;
        await loadOrders(true);
        running = false;
        if (dirty) schedule();
      }, 250);
    };
    socket.on("order-created", schedule);
    socket.on("order-updated", schedule);
    socket.on("payment-confirmed", schedule);
    const disconnect = connectOrderFeed(socket, schedule);
    return () => {
      active = false;
      window.clearTimeout(timer);
      disconnect();
    };
  }, [loadOrders]);
  return { orders, loading, loadError, loadOrders };
}
