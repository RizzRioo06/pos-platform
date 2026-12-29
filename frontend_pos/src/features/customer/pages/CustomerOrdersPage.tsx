import { StripeCustomerPayment } from "../components/StripeCustomerPayment";
import { checkoutKey } from "../../../api/stripeApi";
import { useCustomerCart } from "../CustomerCartContext";
import { customerDraftKey } from "../customerDrafts";
import { ReceiptText } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useLanguage } from "../../../contexts/LanguageContext";
import { listPublicActiveTableOrders, listPublicOrderStatuses } from "../../../api/orderApi";
import type { OrderItem } from "../../../types/domain";
import { formatCurrency, formatTime } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { BottomNav } from "../components/BottomNav";
import { CustomerEmptyState } from "../components/CustomerEmptyState";
import { CustomerHeader } from "../components/CustomerHeader";
import { CustomerShell } from "../components/CustomerShell";
import {
  getNewlyCancelledItems,
  queueCancelledItemsAlert,
  queueWholeOrderCancellationAlert,
  isCancelledOrder,
} from "../customerCancellationAlerts";
import { getLocalizedName } from "../customerTypes";
import {
  getCustomerOrderSession,
  getSubmittedCustomerOrders,
  getCustomerMenuPath,
  removeCustomerActiveOrder,
  removeCustomerSessionOrder,
  type CustomerOrderSession,
  syncCustomerOrderSession,
  updateCustomerSessionOrderStatuses,
} from "../customerSessionOrders";
import { createAppSocket, destroyAppSocket } from "../../../lib/socket";
import { getCustomerText } from "../customerI18n";

const getOrderLabel = (order: CustomerOrderSession["orders"][number]) =>
  order.orderNumber || order.code || order.id.slice(0, 8);

const getItemTotal = (item: OrderItem) => {
  if (item.lineTotal != null) return Number(item.lineTotal);
  return Number(item.unitPrice ?? item.menuItem?.price ?? 0) * Number(item.quantity || 0);
};

const getOrderNote = (order: CustomerOrderSession["orders"][number]) => order.orderNote?.trim();

const getActiveItems = (order: CustomerOrderSession["orders"][number]) =>
  (order.items ?? []).filter((item) => item.status !== "CANCELLED");

const getVisibleOrderTotal = (order: CustomerOrderSession["orders"][number]) => {
  if (order.grandTotal != null || order.totalAmount != null) {
    return Number(order.grandTotal ?? order.totalAmount ?? 0);
  }
  return getActiveItems(order).reduce((sum, item) => sum + getItemTotal(item), 0);
};

export function CustomerOrdersPage() {
  const { identity } = useCustomerCart();
  return <CustomerOrdersSession key={identity ? customerDraftKey(identity) : "no-active-draft"} />;
}
function CustomerOrdersSession() {
  const { language } = useLanguage();
  const { identity, table, store } = useCustomerCart();
  const [session, setSession] = useState<CustomerOrderSession | null>(() =>
    (() => {
      const stored = getCustomerOrderSession();
      if (!identity) return stored;
      return {
        ...identity,
        key: "active-draft",
        tableName: table?.name ?? null,
        orders:
          stored?.mode === identity.mode && stored?.tableId === identity.tableId
            ? stored.orders
            : [],
      };
    })(),
  );
  const [liveOrdersState, setLiveOrdersState] = useState<"loading" | "ready" | "error">(() =>
    session?.mode === "DINE_IN" && Boolean(session.tableId) ? "loading" : "ready",
  );
  const [liveOrdersRefreshKey, setLiveOrdersRefreshKey] = useState(0);
  const [verifiedTableOrders, setVerifiedTableOrders] = useState<CustomerOrderSession["orders"]>(
    [],
  );
  const sessionRef = useRef<CustomerOrderSession | null>(session);
  const liveRefreshSequence = useRef(0);

  const isSharedDineInSession = session?.mode === "DINE_IN" && Boolean(session.tableId);

  const refreshSession = useCallback(() => {
    const updated = getCustomerOrderSession();
    if (identity && (updated?.mode !== identity.mode || updated.tableId !== identity.tableId))
      return;
    setSession(updated);
  }, [identity]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    window.addEventListener("customer-session-orders-updated", refreshSession);
    return () => {
      window.removeEventListener("customer-session-orders-updated", refreshSession);
    };
  }, [refreshSession]);

  useEffect(() => {
    if (!isSharedDineInSession || !session?.tableId) return;

    let active = true;

    const loadSharedTableOrders = async (showError = false) => {
      const requestSequence = ++liveRefreshSequence.current;
      const isCurrentRequest = () =>
        active &&
        requestSequence === liveRefreshSequence.current &&
        (!identity || store.getState().activeKey === customerDraftKey(identity));
      setLiveOrdersState("loading");
      try {
        const activeOrders = await listPublicActiveTableOrders(session.tableId!);
        if (!isCurrentRequest()) return;
        if (activeOrders.some((order) => order.tableId !== session.tableId))
          throw Error("Returned orders belong to a different table.");

        const previousOrders = sessionRef.current?.orders ?? [];
        const previousOrdersById = new Map(previousOrders.map((order) => [order.id, order]));
        const activeOrderIds = new Set(activeOrders.map((order) => order.id));
        const missingOrders = previousOrders.filter((order) => !activeOrderIds.has(order.id));
        let missingOrderStatuses: Awaited<ReturnType<typeof listPublicOrderStatuses>> = [];
        try {
          missingOrderStatuses = await listPublicOrderStatuses(
            missingOrders.map((order) => order.id),
          );
        } catch {
          // The active-list response remains authoritative for the current table view.
          // Keep saved history and avoid guessing whether a missing order was paid or cancelled.
        }
        if (!isCurrentRequest()) return;
        const missingStatusById = new Map(missingOrderStatuses.map((order) => [order.id, order]));

        for (const order of missingOrders) {
          const latest = missingStatusById.get(order.id);
          if (latest) updateCustomerSessionOrderStatuses(latest);
          if (latest && isCancelledOrder(latest)) {
            const removed = removeCustomerSessionOrder(order.id);
            if (removed) queueWholeOrderCancellationAlert(latest);
          } else {
            // Paid orders and records no longer returned by the server leave the
            // active table view, but stay in the customer's submitted history.
            removeCustomerActiveOrder(order.id);
          }
        }

        for (const order of activeOrders) {
          const previousOrder = previousOrdersById.get(order.id) ?? null;
          const newlyCancelledItems = getNewlyCancelledItems(previousOrder, order);
          if (newlyCancelledItems.length > 0) {
            queueCancelledItemsAlert(order, newlyCancelledItems);
          }
        }

        setSession(
          syncCustomerOrderSession(
            {
              mode: "DINE_IN",
              tableId: session.tableId,
              tableName: session.tableName ?? null,
              source: session.source ?? "TABLE",
            },
            activeOrders,
          ),
        );
        setVerifiedTableOrders(activeOrders);
        setLiveOrdersState("ready");
      } catch (error) {
        if (isCurrentRequest()) setLiveOrdersState("error");
        if (isCurrentRequest() && showError) {
          toast.error(getErrorMessage(error, "Unable to refresh table orders"));
        }
      }
    };

    void loadSharedTableOrders(liveOrdersRefreshKey > 0);

    const socket = createAppSocket({
      label: "customer-orders",
      audience: "customer",
      customerSubscription: { tableId: session.tableId },
    });
    const refreshLiveOrders = () => {
      void loadSharedTableOrders(true);
    };

    socket.on("order-created", refreshLiveOrders);
    socket.on("order-updated", refreshLiveOrders);
    socket.on("payment-confirmed", refreshLiveOrders);
    socket.connect();

    return () => {
      active = false;
      socket.off("order-created", refreshLiveOrders);
      socket.off("order-updated", refreshLiveOrders);
      socket.off("payment-confirmed", refreshLiveOrders);
      destroyAppSocket(socket);
    };
  }, [
    isSharedDineInSession,
    session?.source,
    session?.tableId,
    session?.tableName,
    identity,
    store,
    liveOrdersRefreshKey,
  ]);

  const menuPath = getCustomerMenuPath({
    mode: identity?.mode ?? session?.mode ?? "TAKEAWAY",
    source: identity?.source ?? session?.source,
    tableId: identity?.tableId ?? session?.tableId ?? null,
  });
  const orders = useMemo(() => {
    const currentOrders = isSharedDineInSession
      ? liveOrdersState === "ready"
        ? verifiedTableOrders
        : []
      : (session?.orders ?? []);
    return [...currentOrders].reverse();
  }, [isSharedDineInSession, liveOrdersState, verifiedTableOrders, session?.orders]);

  const previousPayments = getSubmittedCustomerOrders()
    .filter(
      (order) =>
        checkoutKey(order.id) &&
        !orders.some((active) => active.id === order.id) &&
        order.orderType === session?.mode &&
        (order.tableId ?? null) === (session?.tableId ?? null) &&
        (order.deliverySessionId ?? null) === (session?.deliverySessionId ?? null),
    )
    .reverse();
  return (
    <CustomerShell>
      <CustomerHeader title={getCustomerText(language, "ordersTitle")} backTo={menuPath} />
      <main className="space-y-4 px-4 py-5 pb-28">
        {isSharedDineInSession && liveOrdersState === "loading" ? (
          <p
            className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground"
            role="status"
          >
            {getCustomerText(language, "refreshingSharedOrders")}
          </p>
        ) : isSharedDineInSession && liveOrdersState === "error" ? (
          <div className="rounded-xl border border-border bg-card p-4" role="alert">
            <p className="text-sm text-muted-foreground">
              Unable to verify current table orders. Saved orders are hidden until the shop can be
              reached.
            </p>
            <button
              type="button"
              className="mt-3 rounded-lg border border-border px-4 py-2 text-sm font-medium"
              onClick={() => setLiveOrdersRefreshKey((current) => current + 1)}
            >
              Retry
            </button>
          </div>
        ) : orders.length === 0 && previousPayments.length ? null : orders.length === 0 ? (
          <CustomerEmptyState
            icon={ReceiptText}
            title={getCustomerText(language, "noOrdersThisSession")}
            description={getCustomerText(language, "ordersSessionDescription")}
          />
        ) : (
          <>
            <div>
              <h1 className="text-lg font-semibold">
                {getCustomerText(language, "orderedThisSession")}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {session?.mode === "DINE_IN"
                  ? getCustomerText(language, "sharedOrdersForTable", {
                      table: session.tableName || getCustomerText(language, "tableOrder"),
                    })
                  : session?.mode === "DELIVERY"
                    ? getCustomerText(language, "deliveryOrder")
                    : getCustomerText(language, "takeawayOrder")}
              </p>
            </div>

            {orders.map((order) => (
              <article
                key={order.id}
                className="rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-4 border-b border-dashed border-border pb-3">
                  <div>
                    <p className="font-semibold">{getOrderLabel(order)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {order.createdAt
                        ? formatTime(order.createdAt)
                        : getCustomerText(language, "recentlyOrdered")}
                    </p>
                  </div>
                  <p className="font-semibold text-primary">
                    {formatCurrency(getVisibleOrderTotal(order))}
                  </p>
                </div>

                {Number(order.discountAmount) > 0 && (
                  <p className="mt-2 text-sm">
                    Discount included · {formatCurrency(-Number(order.discountAmount))}
                  </p>
                )}
                <StripeCustomerPayment
                  key={order.id + "/" + order.grandTotal + "/" + order.discountAmount + "/" + order.updatedAt}
                  id={order.id}
                />
                {getOrderNote(order) && (
                  <div className="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {getCustomerText(language, "orderNote")}
                    </span>
                    <p className="mt-1 leading-6 text-foreground">{getOrderNote(order)}</p>
                  </div>
                )}

                <div className="divide-y divide-dashed divide-border">
                  {getActiveItems(order).map((item, index) => {
                    const itemName =
                      item.manualName ||
                      getLocalizedName(
                        item.menuItem ?? item,
                        language,
                        getCustomerText(language, "menuItem"),
                      );
                    return (
                      <div key={item.id ?? `${order.id}-${index}`} className="py-3">
                        <div className="flex items-start justify-between gap-4 font-medium">
                          <span>
                            {item.quantity}x {itemName}
                          </span>
                          <span className="whitespace-nowrap">
                            {formatCurrency(getItemTotal(item))}
                          </span>
                        </div>

                        {item.modifiers?.map((entry) => (
                          <div
                            key={entry.id ?? entry.modifierOptionId}
                            className="mt-1 flex justify-between gap-4 pl-5 text-sm text-muted-foreground"
                          >
                            <span>{getLocalizedName(entry.modifierOption ?? {}, language)}</span>
                            <span>{formatCurrency(Number(entry.extraPrice ?? 0))}</span>
                          </div>
                        ))}

                        {item.addOns?.map((entry) => (
                          <div
                            key={entry.id ?? entry.addOnId}
                            className="mt-1 flex justify-between gap-4 pl-5 text-sm text-muted-foreground"
                          >
                            <span>+ {getLocalizedName(entry.addOn ?? {}, language)}</span>
                            <span>
                              {formatCurrency(Number(entry.price ?? entry.addOn?.price ?? 0))}
                            </span>
                          </div>
                        ))}

                        {item.customerNote && (
                          <p className="mt-1 pl-5 text-xs text-muted-foreground">
                            {getCustomerText(language, "note")}: {item.customerNote}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </>
        )}
        {previousPayments.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-semibold">Payment history</h2>
            {previousPayments.map((order) => (
              <article key={order.id} className="rounded-xl border border-border p-3">
                <p className="font-semibold">{getOrderLabel(order)}</p>
                {Number(order.discountAmount) > 0 && (
                  <p className="mt-2 text-sm">
                    Discount included · {formatCurrency(-Number(order.discountAmount))}
                  </p>
                )}
                <StripeCustomerPayment
                  key={order.id + "/" + order.grandTotal + "/" + order.discountAmount + "/" + order.updatedAt}
                  id={order.id}
                />
              </article>
            ))}
          </section>
        )}
      </main>
      <BottomNav menuPathOverride={menuPath} />
    </CustomerShell>
  );
}
