import { CircleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { listPublicOrderStatuses } from "../../../api/orderApi";
import type { Order } from "../../../types/domain";
import { createAppSocket, destroyAppSocket } from "../../../lib/socket";
import {
  CUSTOMER_SESSION_ORDERS_UPDATED_EVENT,
  getCustomerOrderSession,
  getSubmittedCustomerOrders,
  removeCustomerActiveOrder,
  removeCustomerSessionOrder,
  updateCustomerSessionOrderStatuses,
} from "../customerSessionOrders";
import {
  CUSTOMER_CANCELLATION_ALERTS_UPDATED_EVENT,
  dismissCancellationAlert,
  getNewlyCancelledItems,
  isCancelledOrder,
  queueCancelledItemsAlert,
  queueWholeOrderCancellationAlert,
  readCancellationAlerts,
  type CancellationAlert,
} from "../customerCancellationAlerts";

const ALERT_AUTO_DISMISS_MS = 8000;
const FALLBACK_ORDER_STATUS_BASE_POLL_INTERVAL_MS = 15000;
const FALLBACK_ORDER_STATUS_MAX_POLL_INTERVAL_MS = 60000;

const getNextFallbackPollDelay = (attempt: number) => {
  const exponentialDelay = Math.min(
    FALLBACK_ORDER_STATUS_MAX_POLL_INTERVAL_MS,
    FALLBACK_ORDER_STATUS_BASE_POLL_INTERVAL_MS * 2 ** Math.max(0, attempt),
  );
  const jitter = Math.floor(Math.random() * 2000);
  return exponentialDelay + jitter;
};

const getRealtimeSubscription = () => ({
  tableId: getCustomerOrderSession()?.tableId ?? null,
  orderIds: getSubmittedCustomerOrders().map((order) => order.id),
});

export function CustomerOrderStatusListener() {
  const [alerts, setAlerts] = useState<CancellationAlert[]>(() => readCancellationAlerts());
  const location = useLocation();
  const shouldEnableRealtime =
    location.pathname.startsWith("/customer") ||
    location.pathname.startsWith("/waiter") ||
    location.pathname.startsWith("/delivery");

  const dismissAlert = (id: string) => {
    dismissCancellationAlert(id);
  };

  useEffect(() => {
    if (!shouldEnableRealtime) return;

    const syncAlerts = () => setAlerts(readCancellationAlerts());
    const socket = createAppSocket({
      label: "customer-order-status",
      audience: "customer",
      customerSubscription: getRealtimeSubscription(),
    });
    let fallbackPollTimeout: number | undefined;
    let statusCheckInFlight = false;
    let fallbackAttempt = 0;

    const notifyRemoved = (order: Order) => {
      queueWholeOrderCancellationAlert(order);
    };

    const stopFallbackPolling = () => {
      if (fallbackPollTimeout === undefined) return;
      window.clearTimeout(fallbackPollTimeout);
      fallbackPollTimeout = undefined;
    };

    const scheduleFallbackPolling = (delayMs: number) => {
      if (socket.connected) return;
      stopFallbackPolling();
      fallbackPollTimeout = window.setTimeout(() => {
        fallbackPollTimeout = undefined;
        void checkSubmittedOrders();
      }, delayMs);
    };

    const checkSubmittedOrders = async () => {
      if (document.hidden || !navigator.onLine || statusCheckInFlight) {
        if (!socket.connected) {
          scheduleFallbackPolling(FALLBACK_ORDER_STATUS_BASE_POLL_INTERVAL_MS);
        }
        return;
      }

      const submittedOrders = getSubmittedCustomerOrders();
      if (submittedOrders.length === 0) {
        stopFallbackPolling();
        fallbackAttempt = 0;
        return;
      }

      statusCheckInFlight = true;
      try {
        const liveOrders = await listPublicOrderStatuses(submittedOrders.map((order) => order.id));
        const liveById = new Map(liveOrders.map((order) => [order.id, order]));

        for (const submittedOrder of submittedOrders) {
          const liveOrder = liveById.get(submittedOrder.id);
          if (liveOrder && isCancelledOrder(liveOrder)) {
            const removed = removeCustomerSessionOrder(submittedOrder.id);
            if (removed) {
              notifyRemoved(liveOrder);
            }
            continue;
          }

          if (!liveOrder) {
            // A missing status record is not proof that the restaurant cancelled it.
            // Keep the submitted history, but remove it from the active table view.
            removeCustomerActiveOrder(submittedOrder.id);
            continue;
          }

          const newlyCancelledItems = getNewlyCancelledItems(submittedOrder, liveOrder);
          updateCustomerSessionOrderStatuses(liveOrder);
          if (newlyCancelledItems.length > 0) {
            queueCancelledItemsAlert(liveOrder, newlyCancelledItems);
          }
        }
        fallbackAttempt = 0;
      } catch {
        // Realtime socket remains the primary path; skip noisy polling errors.
        fallbackAttempt += 1;
      } finally {
        statusCheckInFlight = false;
        if (!socket.connected) {
          scheduleFallbackPolling(getNextFallbackPollDelay(fallbackAttempt));
        }
      }
    };

    const handleSocketConnected = () => {
      stopFallbackPolling();
      fallbackAttempt = 0;
      socket.emit("customer:subscribe", getRealtimeSubscription());
      void checkSubmittedOrders();
    };

    const handleOrderSignal = () => {
      void checkSubmittedOrders();
    };

    const refreshRealtimeSubscription = () => {
      if (socket.connected) {
        socket.emit("customer:subscribe", getRealtimeSubscription());
      }
    };

    const startFallbackPolling = () => {
      if (socket.connected) return;
      if (fallbackPollTimeout !== undefined) return;
      void checkSubmittedOrders();
    };

    const handleVisibilityChange = () => {
      if (!document.hidden && !socket.connected) {
        fallbackAttempt = 0;
        void checkSubmittedOrders();
      } else if (document.hidden) {
        stopFallbackPolling();
      }
    };

    const handleOnline = () => {
      if (!socket.connected) {
        fallbackAttempt = 0;
        void checkSubmittedOrders();
      }
    };

    socket.on("order-updated", handleOrderSignal);
    socket.on("order-deleted", handleOrderSignal);
    socket.on("payment-confirmed", handleOrderSignal);
    socket.on("connect", handleSocketConnected);
    socket.on("disconnect", startFallbackPolling);
    socket.on("connect_error", startFallbackPolling);
    socket.connect();
    window.addEventListener(CUSTOMER_CANCELLATION_ALERTS_UPDATED_EVENT, syncAlerts);
    window.addEventListener(CUSTOMER_SESSION_ORDERS_UPDATED_EVENT, refreshRealtimeSubscription);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnline);

    return () => {
      stopFallbackPolling();
      socket.off("order-updated", handleOrderSignal);
      socket.off("order-deleted", handleOrderSignal);
      socket.off("payment-confirmed", handleOrderSignal);
      socket.off("connect", handleSocketConnected);
      socket.off("disconnect", startFallbackPolling);
      socket.off("connect_error", startFallbackPolling);
      window.removeEventListener(CUSTOMER_CANCELLATION_ALERTS_UPDATED_EVENT, syncAlerts);
      window.removeEventListener(
        CUSTOMER_SESSION_ORDERS_UPDATED_EVENT,
        refreshRealtimeSubscription,
      );
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnline);
      destroyAppSocket(socket);
    };
  }, [shouldEnableRealtime]);

  useEffect(() => {
    if (alerts.length === 0) return;

    const timeoutIds = alerts.map((alert) => {
      const remaining = Math.max(
        0,
        ALERT_AUTO_DISMISS_MS - (Date.now() - (alert.createdAt || Date.now())),
      );
      return window.setTimeout(() => dismissAlert(alert.id), remaining);
    });

    return () => {
      timeoutIds.forEach((timeoutId) => window.clearTimeout(timeoutId));
    };
  }, [alerts]);

  if (alerts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[70] flex justify-center px-4">
      <div className="w-full max-w-2xl space-y-3">
        {alerts.map((alert) => (
          <div
            key={alert.id}
            className="pointer-events-auto overflow-hidden rounded-lg border border-teal-200 bg-teal-50 shadow-lg"
            role="alert"
          >
            <div className="border-t-4 border-teal-500 px-4 py-3 text-teal-950">
              <div className="flex items-start gap-3">
                <div className="pt-0.5 text-teal-600">
                  <CircleAlert className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Order updated</p>
                  <p className="text-sm text-teal-900">{alert.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissAlert(alert.id)}
                  className="rounded-md p-1 text-teal-700 transition hover:bg-teal-100 hover:text-teal-950"
                  aria-label="Dismiss cancellation message"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
