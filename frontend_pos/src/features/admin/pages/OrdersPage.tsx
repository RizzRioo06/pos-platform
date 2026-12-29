import { hasKitchenWork } from "../lib/kitchenRouting";
import { ReceiptDialog } from "../components/ReceiptDialog";
import {
  CalendarDays,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Printer,
  Search,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  type TableSession,
  orderSection,
  shortId,
  isPaidOrder,
  getOrderTime,
  buildOrderDetailPath,
  isOnlineSession,
  isTakeawaySession,
} from "../lib/orderSessions";
import {
  listOrderSections,
  searchOrderSessions,
  orderSessionPage,
  type PaymentFilter,
  type OrderStatusFilter,
} from "../lib/orderList";
import { shopDate, shiftDateValue, formatSelectedDate } from "../lib/shopDay";
import { useStaffWorkflow } from "../layout/staffWorkflow";
import { useOrderHistory } from "../lib/useOrderHistory";
import type { OrderGroupPaymentResult } from "../../../api/paymentApi";
import { queuePaymentReceipt } from "../lib/paymentReceipt";
import { KitchenReprintDialog } from "../components/KitchenReprintDialog";
import { KitchenReprintIntents } from "../../../utils/kitchenReprintIntent";
import { useAuthStore } from "../../../stores/authStore";
import type { Order, OrderItem } from "../../../types/domain";
import { useLanguage } from "../../../contexts/LanguageContext";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { StripePaymentReview } from "../components/StripePaymentReview";
import { OrderGroupPaymentDialog } from "../components/OrderGroupPaymentDialog";
import { StatusPill } from "../../../shared/ui/StatusPill";
import { formatCurrency, formatTime } from "../../../utils/format";
import {
  getNativeKitchenPrintJobs,
  isNativeKitchenPrintServiceAvailable,
  type NativeKitchenPrintJob,
} from "../../../utils/nativeKitchenPrintService";
import { formatOrderPaymentMethod, getOrderDisplaySummary } from "../lib/orderDisplaySummary";

// ============================================================================
// Types
// ============================================================================
type OrderDateFilter = "today" | "yesterday" | "custom";
// ============================================================================
// Helper Functions
// ============================================================================
const toAmount = (value: number | string | null | undefined) => Number(value ?? 0);
const PRINT_JOB_POLL_INTERVAL_MS = 5000;
const getActiveOrderItems = (order: Order) =>
  (order.items ?? []).filter((item) => item.status !== "CANCELLED");
const getStatusTone = (status?: string) => {
  switch (status) {
    case "COMPLETED":
      return "success";
    case "OPEN":
      return "info";
    case "READY":
      return "warning";
    case "PREPARING":
      return "info";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
};

const getPaymentTone = (status?: string) => {
  switch (status) {
    case "PAID":
    case "CONFIRMED":
      return "success";
    case "CANCELLED":
      return "danger";
    case "REFUNDED":
    case "FAILED":
      return "danger";
    default:
      return "neutral";
  }
};

export function OrdersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const allOpen = searchParams.get("scope") === "open";
  const changeView = (field: "scope" | "section", value: string) => {
    const next = new URLSearchParams(searchParams);
    next.delete("unassigned");
    if (value) next.set(field, value);
    else next.delete(field);
    setOnlineSearch("");
    setSessionPage(1);
    setSearchParams(next, { replace: true });
  };
  const { language } = useLanguage();
  const { settings, timeZone, settingsFailed, retrySettings } = useStaffWorkflow();
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setClock(new Date());
    const timer = window.setInterval(tick, 30000);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, []);
  const today = timeZone ? shopDate(clock, timeZone) : "";
  const yesterday = today ? shiftDateValue(today, -1) : "";
  const [historyPayment, setPaymentFilter] = useState<PaymentFilter>("unpaid");
  const [historyStatus, setOrderStatusFilter] = useState<OrderStatusFilter>("all");
  const [receiptOrderId, setReceiptOrderId] = useState<string | null>(null);
  const [reprintTarget, setReprintTarget] = useState<TableSession | null>(null);
  const reprintTargetRef = useRef<string | null>(null);
  const reprintIntents = useMemo(() => new KitchenReprintIntents(window.localStorage), []);
  const requesterId = useAuthStore((state) => state.user?.id);
  const [paymentTarget, setPaymentTarget] = useState<TableSession | null>(null);
  const [onlineSearch, setOnlineSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<OrderDateFilter>("today");
  const [customDate, setCustomDate] = useState("");
  const [showCompactFilters, setShowCompactFilters] = useState(false);
  const [printJobs, setPrintJobs] = useState<NativeKitchenPrintJob[]>([]);
  const [sessionPage, setSessionPage] = useState(1);
  const customDateInputRef = useRef<HTMLInputElement | null>(null);
  const activeOrderSection = orderSection(searchParams.get("section"), settings?.defaultOrderType);
  const paymentFilter = allOpen ? "unpaid" : historyPayment;
  const orderStatusFilter = allOpen ? "all" : historyStatus;
  const selectedOrderDate =
    dateFilter === "today" ? today : dateFilter === "yesterday" ? yesterday : customDate;
  const { orders, loading, loadError, loadOrders, recordPayment } = useOrderHistory(
    selectedOrderDate,
    timeZone,
    allOpen,
  );
  const isViewingToday = selectedOrderDate === today;
  const printJobsPollTimeoutRef = useRef<number | null>(null);

  const syncDateFilterFromValue = (dateValue: string) => {
    if (dateValue === today) {
      setDateFilter("today");
      return;
    }
    if (dateValue === yesterday) {
      setDateFilter("yesterday");
      return;
    }
    setDateFilter("custom");
    setCustomDate(dateValue);
  };

  const handleMoveSelectedDate = (dayOffset: number) => {
    const nextDate = shiftDateValue(selectedOrderDate, dayOffset);
    if (dayOffset > 0 && nextDate > today) {
      return;
    }
    syncDateFilterFromValue(nextDate);
  };
  const openCalendarPicker = () => {
    setDateFilter("custom");
    setCustomDate(selectedOrderDate);
    window.setTimeout(() => {
      const input = customDateInputRef.current;
      if (!input) return;
      input.showPicker?.();
      input.click();
    }, 0);
  };
  const paymentFilterLabel =
    paymentFilter === "paid" ? "Paid" : paymentFilter === "unpaid" ? "Unpaid" : "All payments";
  const orderStatusFilterLabel =
    orderStatusFilter === "pending"
      ? "Pending"
      : orderStatusFilter === "done"
        ? "Completed"
        : "All statuses";

  useEffect(() => {
    if (!isNativeKitchenPrintServiceAvailable()) return;
    let active = true;
    const stopPrintJobPolling = () => {
      if (printJobsPollTimeoutRef.current != null) {
        window.clearTimeout(printJobsPollTimeoutRef.current);
        printJobsPollTimeoutRef.current = null;
      }
    };

    const schedulePrintJobPolling = (delayMs = PRINT_JOB_POLL_INTERVAL_MS) => {
      if (!active || document.hidden) return;
      stopPrintJobPolling();
      printJobsPollTimeoutRef.current = window.setTimeout(() => {
        printJobsPollTimeoutRef.current = null;
        refreshJobs();
      }, delayMs);
    };

    const refreshJobs = () => {
      if (!active || document.hidden) return;
      void getNativeKitchenPrintJobs()
        .then((result) => {
          if (active) setPrintJobs(result.jobs ?? []);
        })
        .catch(() => {
          if (active) setPrintJobs([]);
        })
        .finally(() => {
          schedulePrintJobPolling();
        });
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopPrintJobPolling();
        return;
      }

      refreshJobs();
    };

    refreshJobs();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      active = false;
      stopPrintJobPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const latestPrintJobByOrderId = useMemo(() => {
    const result = new Map<string, NativeKitchenPrintJob>();
    for (const job of printJobs) {
      if (!result.has(job.orderId)) result.set(job.orderId, job);
    }
    return result;
  }, [printJobs]);

  const unassignedOnly =
    allOpen && activeOrderSection === "TABLE" && searchParams.get("unassigned") === "1";
  const { sections, hasOrders } = useMemo(
    () =>
      listOrderSections(orders, {
        payment: paymentFilter,
        status: orderStatusFilter,
        allOpen,
        unassignedOnly,
      }),
    [orders, paymentFilter, orderStatusFilter, allOpen, unassignedOnly],
  );
  const visibleOrderGroups = sections[activeOrderSection];
  const filteredVisibleOrderGroups = useMemo(
    () =>
      activeOrderSection === "TABLE"
        ? visibleOrderGroups
        : searchOrderSessions(visibleOrderGroups, onlineSearch, clock.getTime()),
    [activeOrderSection, onlineSearch, visibleOrderGroups, clock],
  );
  const {
    totalSessionPages,
    safeSessionPage,
    paginatedVisibleOrderGroups,
    visibleSessionStart,
    visibleSessionEnd,
    paginationPages,
  } = useMemo(
    () => orderSessionPage(filteredVisibleOrderGroups, sessionPage),
    [filteredVisibleOrderGroups, sessionPage],
  );

  useEffect(() => {
    setSessionPage(1);
  }, [selectedOrderDate, paymentFilter, orderStatusFilter, activeOrderSection, onlineSearch]);

  useEffect(() => {
    if (sessionPage !== safeSessionPage) {
      setSessionPage(safeSessionPage);
    }
  }, [safeSessionPage, sessionPage]);

  const getLocalizedName = (
    value?: {
      name?: string;
      nameEn?: string;
      nameMy?: string;
      nameTh?: string;
    } | null,
  ) => {
    if (!value) return "";
    if (language === "MM") return value.nameMy || value.nameEn || value.name || "";
    if (language === "TH") return value.nameTh || value.nameEn || value.name || "";
    return value.nameEn || value.name || value.nameMy || value.nameTh || "";
  };

  const getItemName = (item: OrderItem) => {
    return getLocalizedName(item.menuItem) || getLocalizedName(item) || "Menu item";
  };

  const getItemOptions = (item: OrderItem) => {
    const addOns = item.addOns?.map((entry) => getLocalizedName(entry.addOn)).filter(Boolean) ?? [];
    const modifiers =
      item.modifiers
        ?.map((entry) => {
          const optionName = getLocalizedName(entry.modifierOption);
          const groupName = getLocalizedName(entry.modifierOption?.modifierGroup);
          return groupName && optionName ? `${groupName}: ${optionName}` : optionName;
        })
        .filter(Boolean) ?? [];

    return [item.options, ...addOns, ...modifiers].filter(Boolean).join(", ");
  };

  const getOrderNumber = (order: Order) => {
    return order.orderNumber || order.code || shortId(order.id);
  };

  const handleOpenPaymentMethod = (table: TableSession) => {
    if (table.payableOrders.length === 0) {
      toast.error("Cancelled orders cannot be paid");
      return;
    }
    setPaymentTarget(table);
  };

  const handlePaymentRecorded = async (
    payment: OrderGroupPaymentResult,
    _reviewedOrders: Order[],
    shouldPrintReceipt: boolean,
  ) => {
    recordPayment(payment);

    if (shouldPrintReceipt) {
      await queuePaymentReceipt(payment.orders);
      toast.success(`Payment confirmed for ${paymentTarget?.tableName} and receipt queued`);
    } else {
      toast.success(`Payment confirmed for ${paymentTarget?.tableName} without receipt`);
    }
  };

  const handlePrintSession = (table: TableSession) => {
    if (reprintTargetRef.current) return;
    const orders = [
      ...new Map(table.orders.filter(hasKitchenWork).map((order) => [order.id, order])).values(),
    ];
    if (!orders.length) return;
    reprintTargetRef.current = table.key;
    setReprintTarget({
      ...table,
      orders,
      latestOrderId: orders.reduce((a, b) => (getOrderTime(a) > getOrderTime(b) ? a : b)).id,
    });
  };

  const closeReprintReview = () => {
    reprintTargetRef.current = null;
    setReprintTarget(null);
  };

  const renderOrderGrid = (sessions: TableSession[]) => (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {sessions.map((table) => {
        const bill = getOrderDisplaySummary(table.payableOrders, table.orders.filter(isPaidOrder));
        const displayTotal = allOpen
          ? { label: "Amount due", amount: bill.due.total }
          : bill.history;
        return (
          <div
            key={table.key}
            className={`rounded-lg border shadow-sm transition-all ${
              table.paymentStatus === "UNPAID"
                ? "border-orange-200 bg-orange-50/50 dark:border-orange-900 dark:bg-orange-950/20"
                : table.paymentStatus === "CANCELLED"
                  ? "border-destructive/30 bg-destructive/5"
                  : "border-border bg-card/50 opacity-75"
            }`}
          >
            <div className="border-b border-border/50 px-3 py-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">{table.tableName}</h3>
                  {(isOnlineSession(table) || isTakeawaySession(table)) && table.customerName && (
                    <p className="mt-0.5 text-sm text-muted-foreground">{table.customerName}</p>
                  )}
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    <StatusPill label={table.orderType} tone="info" />
                    {table.allCancelled && <StatusPill label="CANCELLED" tone="danger" />}
                    <span className="text-xs text-muted-foreground">
                      {bill.paid.itemCount + bill.due.itemCount} items / {table.orders.length} order
                      {table.orders.length !== 1 ? "s" : ""}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {table.paymentStatus === "PAID" ? "Paid " : ""}
                      {formatTime(table.paidAt ?? table.lastOrderTime, "en-GB", timeZone)}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  {bill.paymentMethod && (
                    <>
                      <p className="text-xs text-muted-foreground">Paid on shown orders</p>
                      <p className="text-lg font-bold">{formatCurrency(bill.paid.total)}</p>
                      <p className="text-xs text-muted-foreground">{bill.paymentMethod}</p>
                    </>
                  )}
                  {bill.showAmountDue && (
                    <>
                      <p className="text-xs text-muted-foreground">{displayTotal.label}</p>
                      <p className="text-lg font-bold">{formatCurrency(displayTotal.amount)}</p>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-2 px-3 py-2">
              {table.orders.map((order, orderIndex) => (
                <div
                  key={order.id}
                  className="space-y-1 rounded-lg border border-border/50 bg-background/50 p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs font-semibold">{getOrderNumber(order)}</p>
                      <div className="flex items-center gap-1">
                        <Clock className="h-2.5 w-2.5 text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">
                          {allOpen && order.createdAt && timeZone
                            ? shopDate(new Date(order.createdAt), timeZone) +
                              " · " +
                              formatTime(order.createdAt, "en-GB", timeZone)
                            : formatTime(order.createdAt || "", "en-GB", timeZone)}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-0.5">
                      <StatusPill
                        label={order.status ?? "OPEN"}
                        tone={getStatusTone(order.status)}
                      />
                      {order.paymentStatus && (
                        <StatusPill
                          label={order.paymentStatus}
                          tone={getPaymentTone(order.paymentStatus)}
                        />
                      )}
                      {isPaidOrder(order) && (
                        <span className="text-xs text-muted-foreground">
                          {formatOrderPaymentMethod(order.paymentMethod)}
                        </span>
                      )}
                      {order.stripePayments?.[0] && (
                        <span className="text-xs font-medium">
                          Stripe · {order.stripePayments[0].status.replaceAll("_", " ")}
                        </span>
                      )}
                      {latestPrintJobByOrderId.get(order.id) && (
                        <StatusPill
                          label={`PRINT ${latestPrintJobByOrderId.get(order.id)?.status.toUpperCase()}`}
                          tone={
                            latestPrintJobByOrderId.get(order.id)?.status === "success"
                              ? "success"
                              : latestPrintJobByOrderId.get(order.id)?.status === "failed"
                                ? "danger"
                                : latestPrintJobByOrderId.get(order.id)?.status === "printing"
                                  ? "info"
                                  : "warning"
                          }
                        />
                      )}
                    </div>
                  </div>

                  <div className="space-y-1 border-t border-border/30 pt-1">
                    {(paymentFilter === "unpaid"
                      ? getActiveOrderItems(order)
                      : (order.items ?? [])
                    ).map((item, itemIndex) => {
                      const itemCancelled = item.status === "CANCELLED";
                      const lineTotal =
                        item.lineTotal != null
                          ? toAmount(item.lineTotal)
                          : toAmount(item.unitPrice) * item.quantity;

                      return (
                        <div
                          key={item.id ?? `${order.id}-item-${itemIndex}`}
                          className={`flex items-start justify-between gap-2 text-xs ${
                            itemCancelled ? "opacity-60" : ""
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p
                                className={`font-medium truncate ${
                                  itemCancelled ? "line-through text-muted-foreground" : ""
                                }`}
                              >
                                {item.quantity}x {getItemName(item)}
                              </p>
                              {itemCancelled && (
                                <span className="shrink-0 rounded-full bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                                  Cancelled
                                </span>
                              )}
                            </div>
                            {getItemOptions(item) && (
                              <p
                                className={`truncate text-xs ${
                                  itemCancelled
                                    ? "text-muted-foreground/70 line-through"
                                    : "text-muted-foreground"
                                }`}
                              >
                                {getItemOptions(item)}
                              </p>
                            )}
                          </div>
                          <p
                            className={`whitespace-nowrap font-mono text-xs ${
                              itemCancelled ? "text-muted-foreground" : "font-semibold"
                            }`}
                          >
                            {itemCancelled ? "-" : formatCurrency(lineTotal)}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {orderIndex === table.orders.length - 1 && (
                    <div className="flex gap-1 border-t border-border/30 pt-1">
                      <button
                        type="button"
                        onClick={() => navigate(buildOrderDetailPath(table, order))}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-blue/10 px-2 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue/20"
                      >
                        <Eye className="h-3 w-3" />
                        Details
                      </button>
                      {table.orders.some(hasKitchenWork) && (
                        <button
                          type="button"
                          onClick={() => handlePrintSession(table)}
                          className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-primary/10 px-2 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
                          disabled={reprintTarget?.key === table.key}
                        >
                          <Printer className="h-3 w-3" />
                          Reprint
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="border-t border-border/50 bg-background/50 px-3 py-1.5 space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Items Total</span>
                <span className="font-mono font-medium">
                  {formatCurrency(bill.paid.subtotal + bill.due.subtotal)}
                </span>
              </div>
              {bill.paid.deliveryFee + bill.due.deliveryFee > 0 && (
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Delivery Fee</span>
                  <span className="font-mono font-medium">
                    {formatCurrency(bill.paid.deliveryFee + bill.due.deliveryFee)}
                  </span>
                </div>
              )}
              {bill.paymentMethod && (
                <div className="flex justify-between border-t border-border/30 pt-1">
                  <span className="text-xs font-semibold">Paid on shown orders</span>
                  <span className="font-mono text-sm font-bold">
                    {formatCurrency(bill.paid.total)}
                  </span>
                </div>
              )}
              {bill.showAmountDue && (
                <div className="flex justify-between border-t border-border/30 pt-1">
                  <span className="text-xs font-semibold">{displayTotal.label}</span>
                  <span className="font-mono text-sm font-bold">
                    {formatCurrency(displayTotal.amount)}
                  </span>
                </div>
              )}
            </div>

            <div className="border-t border-border/50 px-3 py-1.5">
              {table.paymentStatus === "UNPAID" ? (
                <button
                  type="button"
                  onClick={() => handleOpenPaymentMethod(table)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-success px-3 py-1.5 text-xs font-medium text-success-foreground hover:bg-success/90"
                  disabled={table.payableOrders.length === 0}
                >
                  <CheckCircle className="h-3 w-3" />
                  {table.payableOrders.some((o) => o.splitBillId)
                    ? "Continue split payment"
                    : bill.history.grouped
                      ? "Review full bill"
                      : "Confirm Payment"}
                </button>
              ) : table.paymentStatus === "CANCELLED" ? (
                <div className="flex items-center justify-center gap-2 rounded-lg bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive">
                  <XCircle className="h-3 w-3" />
                  Cancelled
                </div>
              ) : (
                <div className="flex gap-2">
                  <div className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-success/20 px-3 py-1.5 text-xs font-medium text-success">
                    <CheckCircle className="h-3 w-3" />
                    Paid
                  </div>
                  <button
                    type="button"
                    onClick={() => setReceiptOrderId(table.orders.find(isPaidOrder)!.id)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
                    disabled={!table.orders.some(isPaidOrder)}
                  >
                    <Printer className="h-3 w-3" />
                    Receipts
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  if (!today)
    return settingsFailed ? (
      <div role="alert">
        Unable to load the shop time zone.{" "}
        <button type="button" onClick={retrySettings}>
          Retry
        </button>
      </div>
    ) : (
      <Skeleton className="h-40" />
    );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-3">
        <div>
          <h2 className="text-xl">Live Orders</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {allOpen
              ? "Open unpaid bills across all shop days"
              : "Order history for " + selectedOrderDate}
          </p>
        </div>
        <button
          type="button"
          onClick={() => changeView("scope", allOpen ? "" : "open")}
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-primary"
        >
          {allOpen ? "Back to daily history" : "View all open bills"}
        </button>
        {unassignedOnly && (
          <div className="text-sm">
            Showing orders without an assigned table.{" "}
            <button
              type="button"
              className="font-semibold text-primary underline"
              onClick={() => changeView("section", "table")}
            >
              Show all tables
            </button>
          </div>
        )}
        <StripePaymentReview onSaved={loadOrders} />
        {!allOpen && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => handleMoveSelectedDate(-1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="min-w-[160px] px-2 text-center text-sm font-medium text-foreground">
                  {formatSelectedDate(selectedOrderDate)}
                </div>
                <button
                  type="button"
                  onClick={() => handleMoveSelectedDate(1)}
                  disabled={isViewingToday}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Next day"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="hidden flex-wrap items-center gap-2 md:flex">
                {(["today", "yesterday", "custom"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      if (value === "today") {
                        setDateFilter("today");
                        return;
                      }
                      if (value === "yesterday") {
                        setDateFilter("yesterday");
                        return;
                      }
                      openCalendarPicker();
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      dateFilter === value
                        ? "border-primary/30 bg-primary/10 text-primary shadow-sm"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {value === "custom" ? (
                      <>
                        <CalendarDays className="h-3.5 w-3.5" />
                        Calendar
                      </>
                    ) : (
                      value.charAt(0).toUpperCase() + value.slice(1)
                    )}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowCompactFilters((current) => !current)}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-sm md:hidden"
              >
                <SlidersHorizontal className="h-4 w-4" />
                Filters
              </button>
              <input
                ref={customDateInputRef}
                type="date"
                value={customDate}
                onChange={(event) => syncDateFilterFromValue(event.target.value || today)}
                className="pointer-events-none absolute h-0 w-0 opacity-0"
                tabIndex={-1}
                aria-hidden="true"
              />
            </div>
            <div className="hidden flex-wrap items-center gap-4 md:flex">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Payment
                </span>
                <div className="flex rounded-lg border border-border bg-muted/30 p-1">
                  {(
                    [
                      { value: "all", label: "All" },
                      { value: "paid", label: "Paid" },
                      { value: "unpaid", label: "Unpaid" },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setPaymentFilter(option.value)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        paymentFilter === option.value
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Status
                </span>
                <div className="flex rounded-lg border border-border bg-muted/30 p-1">
                  {(
                    [
                      { value: "all", label: "All" },
                      { value: "pending", label: "Pending" },
                      { value: "done", label: "Completed" },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setOrderStatusFilter(option.value)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        orderStatusFilter === option.value
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {showCompactFilters && (
              <div className="space-y-3 rounded-xl border border-border bg-card p-3 shadow-sm md:hidden">
                <div className="flex flex-wrap gap-2">
                  {(["today", "yesterday", "custom"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        if (value === "today") {
                          setDateFilter("today");
                          return;
                        }
                        if (value === "yesterday") {
                          setDateFilter("yesterday");
                          return;
                        }
                        openCalendarPicker();
                      }}
                      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        dateFilter === value
                          ? "border-primary/30 bg-primary/10 text-primary shadow-sm"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {value === "custom" ? (
                        <>
                          <CalendarDays className="h-3.5 w-3.5" />
                          Calendar
                        </>
                      ) : (
                        value.charAt(0).toUpperCase() + value.slice(1)
                      )}
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Payment
                  </p>
                  <div className="flex rounded-lg border border-border bg-muted/30 p-1">
                    {(
                      [
                        { value: "all", label: "All" },
                        { value: "paid", label: "Paid" },
                        { value: "unpaid", label: "Unpaid" },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setPaymentFilter(option.value)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          paymentFilter === option.value
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Status
                  </p>
                  <div className="flex rounded-lg border border-border bg-muted/30 p-1">
                    {(
                      [
                        { value: "all", label: "All" },
                        { value: "pending", label: "Pending" },
                        { value: "done", label: "Completed" },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setOrderStatusFilter(option.value)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          orderStatusFilter === option.value
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              Showing: {formatSelectedDate(selectedOrderDate)} · {paymentFilterLabel} ·{" "}
              {orderStatusFilterLabel}
            </p>
          </>
        )}
      </div>

      {/* Content */}
      {loadError ? (
        <div role="alert" className="rounded-xl border border-border bg-card p-4">
          {loadError}{" "}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => void loadOrders()}
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-3">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : !hasOrders ? (
        <EmptyState
          title="No active orders"
          description={
            allOpen
              ? "All open bills have been cleared."
              : "No orders matched the selected date, payment filter, and order status filter."
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid w-full max-w-2xl grid-cols-1 gap-2 rounded-xl border border-border bg-muted/30 p-1 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => changeView("section", "table")}
              className={`flex min-w-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                activeOrderSection === "TABLE"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="truncate">Table Orders</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  activeOrderSection === "TABLE"
                    ? "bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground"
                }`}
              >
                {sections.TABLE.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => changeView("section", "takeaway")}
              className={`flex min-w-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                activeOrderSection === "TAKEAWAY"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="truncate">Counter / takeaway</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  activeOrderSection === "TAKEAWAY"
                    ? "bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground"
                }`}
              >
                {sections.TAKEAWAY.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => changeView("section", "online")}
              className={`flex min-w-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                activeOrderSection === "ONLINE"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="truncate">Delivery Orders</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  activeOrderSection === "ONLINE"
                    ? "bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground"
                }`}
              >
                {sections.ONLINE.length}
              </span>
            </button>
          </div>

          {activeOrderSection !== "TABLE" && (
            <div className="relative max-w-xl">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={onlineSearch}
                onChange={(event) => setOnlineSearch(event.target.value)}
                placeholder={
                  activeOrderSection === "TAKEAWAY"
                    ? "Search takeaway customer name or order code"
                    : "Search delivery customer name or order code"
                }
                className="w-full rounded-lg border border-border bg-input-background py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          )}

          {filteredVisibleOrderGroups.length > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Showing {visibleSessionStart}-{visibleSessionEnd} of{" "}
                {filteredVisibleOrderGroups.length} sessions
              </p>
              {totalSessionPages > 1 && (
                <div className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setSessionPage((current) => Math.max(1, current - 1))}
                    disabled={safeSessionPage === 1}
                    className="rounded-full border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Previous
                  </button>
                  {paginationPages.map((pageNumber) => (
                    <button
                      key={pageNumber}
                      type="button"
                      onClick={() => setSessionPage(pageNumber)}
                      className={`h-10 min-w-10 rounded-full border px-3 text-sm font-semibold transition-colors ${
                        safeSessionPage === pageNumber
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-foreground hover:bg-muted"
                      }`}
                    >
                      {pageNumber}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setSessionPage((current) => Math.min(totalSessionPages, current + 1))
                    }
                    disabled={safeSessionPage === totalSessionPages}
                    className="rounded-full border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}

          {filteredVisibleOrderGroups.length > 0 ? (
            renderOrderGrid(paginatedVisibleOrderGroups)
          ) : (
            <div className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">
              {activeOrderSection === "TABLE"
                ? "No active table orders."
                : activeOrderSection === "TAKEAWAY"
                  ? onlineSearch.trim()
                    ? "No takeaway orders matched this search."
                    : "No active takeaway orders."
                  : onlineSearch.trim()
                    ? "No online orders matched this search."
                    : "No active online orders."}
            </div>
          )}
        </div>
      )}

      {receiptOrderId && (
        <ReceiptDialog
          key={receiptOrderId}
          orderId={receiptOrderId}
          onClose={() => setReceiptOrderId(null)}
        />
      )}
      {reprintTarget && requesterId && (
        <KitchenReprintDialog
          key={`${requesterId}:${reprintTarget.key}`}
          scope={`${requesterId}:${reprintTarget.reprintScope}`}
          label={reprintTarget.tableName}
          orders={reprintTarget.orders}
          latestOrderId={reprintTarget.latestOrderId}
          intents={reprintIntents}
          onClose={closeReprintReview}
          onQueued={(job) => {
            toast.success(
              job.status === "CANCELLED"
                ? "Unaccepted reprint request closed. No new ticket sent."
                : job.status === "PRINTED"
                  ? "This reprint was already marked printed. No new ticket queued."
                  : "Kitchen reprint request accepted. Check the existing ticket before retrying.",
            );
            closeReprintReview();
          }}
        />
      )}
      {paymentTarget && (
        <OrderGroupPaymentDialog
          anchorOrderId={paymentTarget.payableOrders[0]!.id}
          title={`Pay ${paymentTarget.tableName}`}
          onClose={() => setPaymentTarget(null)}
          onReconcile={loadOrders}
          onPaid={handlePaymentRecorded}
        />
      )}
    </div>
  );
}
