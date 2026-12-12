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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { listOrders, getOrderById } from "../../../api/orderApi";
import type { OrderGroupPaymentResult } from "../../../api/paymentApi";
import { createPrintJob } from "../../../api/printJobApi";
import { KitchenReprintDialog } from "../components/KitchenReprintDialog";
import { KitchenReprintIntents } from "../../../utils/kitchenReprintIntent";
import { useAuthStore } from "../../../stores/authStore";
import { getShopSettings } from "../../../api/settingsApi";
import type { Order, OrderItem } from "../../../types/domain";
import { useLanguage } from "../../../contexts/LanguageContext";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { OrderGroupPaymentDialog } from "../components/OrderGroupPaymentDialog";
import { StatusPill } from "../../../shared/ui/StatusPill";
import { formatCurrency, formatTime } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { getPrinterSettings } from "../../../utils/printerSettings";
import {
  getNativeKitchenPrintJobs,
  isNativeKitchenPrintServiceAvailable,
  type NativeKitchenPrintJob,
} from "../../../utils/nativeKitchenPrintService";
import { createAppSocket, destroyAppSocket } from "../../../lib/socket";
import { applyPaymentConfirmation } from "../../../lib/paymentSocket";
import { formatOrderPaymentMethod, getOrderDisplaySummary } from "../lib/orderDisplaySummary";

// ============================================================================
// Types
// ============================================================================
interface TableSession {
  tableId: string;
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

type OrderDateFilter = "today" | "yesterday" | "custom";
type OrderSection = "TABLE" | "TAKEAWAY" | "ONLINE";
type PaymentFilter = "all" | "paid" | "unpaid";
type OrderStatusFilter = "all" | "pending" | "done";
const SESSIONS_PER_PAGE = 15;
const ADMIN_ORDER_FETCH_LIMIT = 1000;

// ============================================================================
// Helper Functions
// ============================================================================
const toAmount = (value: number | string | null | undefined) => Number(value ?? 0);
const ONLINE_NAME_SEARCH_WINDOW_MS = 15 * 60 * 1000;
const PRINT_JOB_POLL_INTERVAL_MS = 5000;
const toDateInputValue = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getTodayInputValue = () => toDateInputValue(new Date());

const getYesterdayInputValue = () => {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return toDateInputValue(date);
};

const shiftDateValue = (dateValue: string, dayOffset: number) => {
  const [year, month, day] = dateValue.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + dayOffset);
  return toDateInputValue(date);
};

const formatSelectedDate = (dateValue: string) => {
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
};

const getDayRange = (dateValue: string) => {
  const [year, month, day] = dateValue.split("-").map(Number);
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  const end = new Date(year, month - 1, day, 23, 59, 59, 999);
  return {
    startDate: start.toISOString(),
    endDate: end.toISOString(),
  };
};

const shortId = (id: string) => (id.length > 12 ? `${id.slice(0, 8)}...${id.slice(-4)}` : id);

const isRecentOnlineSession = (session: TableSession) =>
  Date.now() - session.lastOrderTime.getTime() <= ONLINE_NAME_SEARCH_WINDOW_MS;

const isPaidOrder = (order: Order) =>
  order.paymentStatus === "PAID" || order.paymentStatus === "CONFIRMED";

const isCancelledOrder = (order: Order) => order.status === "CANCELLED";
const isDoneOrder = (order: Order) => order.status === "COMPLETED";
const isPendingOrder = (order: Order) => !isCancelledOrder(order) && !isDoneOrder(order);

const isPayableOrder = (order: Order) =>
  order.status === "OPEN" && order.paymentStatus === "UNPAID";
const getActiveOrderItems = (order: Order) =>
  (order.items ?? []).filter((item) => item.status !== "CANCELLED");
const getPrintableOrders = (orders: Order[]) =>
  orders
    .filter((order) => !isCancelledOrder(order))
    .map((order) => ({ ...order, items: getActiveOrderItems(order) }))
    .filter((order) => (order.items ?? []).length > 0);

const toValidDate = (value?: string | null) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

const getOrderTime = (order: Order) => toValidDate(order.createdAt) ?? new Date(0);

const getPaidTime = (order: Order) => toValidDate(order.paidAt) ?? toValidDate(order.createdAt);

const getPaidBucket = (order: Order) => {
  const paidAt = getPaidTime(order);
  if (!paidAt) return order.id;
  const bucket = new Date(paidAt);
  bucket.setSeconds(0, 0);
  return bucket.toISOString();
};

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

const buildOrderDetailPath = (table: TableSession, order: Order) => {
  if (table.allPaid) {
    const orderIds = table.orders.map((sessionOrder) => sessionOrder.id).join(",");
    return `/admin/order-detail?orderIds=${encodeURIComponent(orderIds)}`;
  }

  if (table.orderType === "DELIVERY") {
    return `/admin/order-detail?deliverySessionId=${encodeURIComponent(
      order.deliverySessionId || order.id,
    )}`;
  }

  if (table.orderType === "DINE_IN") {
    return `/admin/order-detail?tableId=${encodeURIComponent(table.tableId)}`;
  }

  return `/admin/order-detail?orderId=${order.id}`;
};

/**
 * Group orders by table and calculate session totals
 */
function groupOrdersByTable(orders: Order[], includePaid: boolean): Record<string, TableSession> {
  const grouped: Record<string, TableSession> = {};

  for (const order of orders) {
    const paid = isPaidOrder(order);
    if (paid && !includePaid) {
      continue;
    }

    const orderType = order.orderType || "DINE_IN";
    const orderLabel = order.orderNumber || order.code || shortId(order.id);
    const isDeliverySession = orderType === "DELIVERY";
    const isTakeawaySession = orderType === "TAKEAWAY";
    const baseTableId = isDeliverySession
      ? order.deliverySessionId || order.id
      : isTakeawaySession
        ? order.id
        : order.tableId || order.table?.id || order.tableNumber || "walk-in";
    const tableId = paid ? `paid:${baseTableId}:${getPaidBucket(order)}` : baseTableId;
    const tableName =
      orderType === "DELIVERY"
        ? `Delivery ${order.deliverySessionCode || orderLabel}`
        : orderType === "TAKEAWAY"
          ? `Takeaway ${orderLabel}`
          : order.table?.name ||
            (order.tableNumber ? `Table ${order.tableNumber}` : null) ||
            order.customerName ||
            "Walk-in";

    if (!grouped[tableId]) {
      grouped[tableId] = {
        tableId,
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
      grouped[tableId].orders.push(order);
    }

    if (isPayableOrder(order)) {
      grouped[tableId].payableOrders.push(order);
    }

    // Track latest order
    const orderTime = getOrderTime(order);
    if (orderTime > grouped[tableId].lastOrderTime) {
      grouped[tableId].lastOrderTime = orderTime;
      grouped[tableId].latestOrderId = order.id;
      grouped[tableId].customerName = order.customerName || grouped[tableId].customerName;
    }

    const paidTime = getPaidTime(order);
    if (paid && paidTime && (!grouped[tableId].paidAt || paidTime > grouped[tableId].paidAt)) {
      grouped[tableId].paidAt = paidTime;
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
function sortTablesByActivity(sessions: Record<string, TableSession>): TableSession[] {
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

const isOnlineSession = (session: TableSession) => session.orderType === "DELIVERY";

const isTakeawaySession = (session: TableSession) => session.orderType === "TAKEAWAY";

const isTableSession = (session: TableSession) => session.orderType === "DINE_IN";

export function OrdersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { language } = useLanguage();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [usingMock, setUsingMock] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("unpaid");
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatusFilter>("all");
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [reprintTarget, setReprintTarget] = useState<TableSession | null>(null);
  const reprintTargetRef = useRef<string | null>(null);
  const reprintIntents = useMemo(() => new KitchenReprintIntents(window.localStorage), []);
  const requesterId = useAuthStore((state) => state.user?.id);
  const [paymentTarget, setPaymentTarget] = useState<TableSession | null>(null);
  const [shopName, setShopName] = useState("Ahnyar House");
  const [onlineSearch, setOnlineSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<OrderDateFilter>("today");
  const [customDate, setCustomDate] = useState(getTodayInputValue);
  const [showCompactFilters, setShowCompactFilters] = useState(false);
  const [printJobs, setPrintJobs] = useState<NativeKitchenPrintJob[]>([]);
  const [sessionPage, setSessionPage] = useState(1);
  const customDateInputRef = useRef<HTMLInputElement | null>(null);
  const [activeOrderSection, setActiveOrderSection] = useState<OrderSection>(
    searchParams.get("section") === "takeaway"
      ? "TAKEAWAY"
      : searchParams.get("section") === "online"
        ? "ONLINE"
        : "TABLE",
  );
  const selectedOrderDate =
    dateFilter === "today"
      ? getTodayInputValue()
      : dateFilter === "yesterday"
        ? getYesterdayInputValue()
        : customDate;
  const selectedOrderDateRef = useRef(selectedOrderDate);
  const isViewingToday = selectedOrderDate === getTodayInputValue();
  const printJobsPollTimeoutRef = useRef<number | null>(null);

  const syncDateFilterFromValue = (dateValue: string) => {
    if (dateValue === getTodayInputValue()) {
      setDateFilter("today");
      return;
    }
    if (dateValue === getYesterdayInputValue()) {
      setDateFilter("yesterday");
      return;
    }
    setDateFilter("custom");
    setCustomDate(dateValue);
  };

  const handleMoveSelectedDate = (dayOffset: number) => {
    const nextDate = shiftDateValue(selectedOrderDate, dayOffset);
    if (dayOffset > 0 && nextDate > getTodayInputValue()) {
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

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listOrders({
        ...getDayRange(selectedOrderDate),
        limit: ADMIN_ORDER_FETCH_LIMIT,
      });
      setOrders(data ?? []);
      setUsingMock(false);
    } catch (error) {
      setOrders([]);
      setUsingMock(true);
      toast.error(getErrorMessage(error, "Unable to load orders"));
    } finally {
      setLoading(false);
    }
  }, [selectedOrderDate]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    selectedOrderDateRef.current = selectedOrderDate;
  }, [selectedOrderDate]);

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

  useEffect(() => {
    getShopSettings()
      .then((settings) => {
        setShopName(settings.name);
      })
      .catch(() => {
        /* keep default shop name */
      });
  }, []);

  useEffect(() => {
    const socket = createAppSocket({
      label: "admin-orders",
      onUnavailable: () => {
        toast.error("Live order updates are unavailable. Manual refresh still works.");
      },
    });

    socket.on("order-created", (payload: any) => {
      if (
        toDateInputValue(new Date(payload?.createdAt || Date.now())) ===
        selectedOrderDateRef.current
      ) {
        setOrders((prev) => [payload, ...prev]);
      }
      toast.success("New order received");
    });

    socket.on("order-updated", (payload: any) => {
      setOrders((prev) => prev.map((o) => (o.id === payload.id ? payload : o)));
      toast.success("Order updated");
    });

    socket.on("payment-confirmed", (payload: unknown) => {
      if (!payload) return;
      setOrders((prev) => applyPaymentConfirmation(prev, payload));
      toast.success("Payment confirmed");
    });

    socket.connect();

    return () => {
      destroyAppSocket(socket);
    };
  }, []);

  const filteredOrders = useMemo(
    () =>
      orders.filter((order) => {
        if (paymentFilter === "paid" && !isPaidOrder(order)) return false;
        if (paymentFilter === "unpaid" && isPaidOrder(order)) return false;
        if (orderStatusFilter === "done" && !isDoneOrder(order)) return false;
        if (orderStatusFilter === "pending" && !isPendingOrder(order)) return false;
        return true;
      }),
    [orders, paymentFilter, orderStatusFilter],
  );

  // Group and filter orders
  const tableGroups = useMemo(() => {
    const grouped = groupOrdersByTable(filteredOrders, paymentFilter !== "unpaid");
    const sessions = sortTablesByActivity(grouped);
    return paymentFilter === "unpaid"
      ? sessions.filter((session) => session.payableOrders.length > 0)
      : sessions;
  }, [filteredOrders, paymentFilter]);

  const tableOrderGroups = useMemo(
    () => tableGroups.filter((session) => isTableSession(session)),
    [tableGroups],
  );

  const takeawayOrderGroups = useMemo(
    () => tableGroups.filter((session) => isTakeawaySession(session)),
    [tableGroups],
  );

  const onlineOrderGroups = useMemo(
    () => tableGroups.filter((session) => isOnlineSession(session)),
    [tableGroups],
  );

  const visibleOrderGroups =
    activeOrderSection === "TABLE"
      ? tableOrderGroups
      : activeOrderSection === "TAKEAWAY"
        ? takeawayOrderGroups
        : onlineOrderGroups;

  const filteredVisibleOrderGroups = useMemo(() => {
    const query = onlineSearch.trim().toLowerCase();
    if (activeOrderSection === "TABLE" || !query) {
      return visibleOrderGroups;
    }

    return visibleOrderGroups.filter((session) => {
      const alwaysSearchable = [
        session.tableName,
        session.tableId,
        ...session.orders.flatMap((order) => [
          order.orderNumber,
          order.code,
          order.deliverySessionCode,
          order.deliverySessionId,
        ]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      if (alwaysSearchable.includes(query)) return true;

      const recentCustomerNames = isRecentOnlineSession(session)
        ? session.orders
            .map((order) => order.customerName)
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
        : "";

      return recentCustomerNames.includes(query);
    });
  }, [activeOrderSection, onlineSearch, visibleOrderGroups]);

  const totalSessionPages = Math.max(
    1,
    Math.ceil(filteredVisibleOrderGroups.length / SESSIONS_PER_PAGE),
  );
  const safeSessionPage = Math.min(sessionPage, totalSessionPages);
  const paginatedVisibleOrderGroups = useMemo(() => {
    const startIndex = (safeSessionPage - 1) * SESSIONS_PER_PAGE;
    return filteredVisibleOrderGroups.slice(startIndex, startIndex + SESSIONS_PER_PAGE);
  }, [filteredVisibleOrderGroups, safeSessionPage]);
  const visibleSessionStart = filteredVisibleOrderGroups.length
    ? (safeSessionPage - 1) * SESSIONS_PER_PAGE + 1
    : 0;
  const visibleSessionEnd = filteredVisibleOrderGroups.length
    ? Math.min(safeSessionPage * SESSIONS_PER_PAGE, filteredVisibleOrderGroups.length)
    : 0;
  const paginationPages = useMemo(() => {
    const maxButtons = 7;
    if (totalSessionPages <= maxButtons) {
      return Array.from({ length: totalSessionPages }, (_, index) => index + 1);
    }

    const start = Math.max(1, Math.min(safeSessionPage - 3, totalSessionPages - (maxButtons - 1)));
    return Array.from({ length: maxButtons }, (_, index) => start + index);
  }, [safeSessionPage, totalSessionPages]);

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

  const getReceiptIdempotencyKey = (ordersToPrint: Order[], paymentMethod: "CASH" | "PROMPTPAY") =>
    `receipt:${ordersToPrint
      .map((order) => order.id)
      .sort()
      .join(",")}:payment:${paymentMethod}:v1`;

  const queueReceiptPrintJob = async ({
    orders: ordersToPrint,
    paymentMethod,
    receivedAmount,
    isReprint = false,
  }: {
    orders: Order[];
    paymentMethod: "CASH" | "PROMPTPAY";
    receivedAmount?: number;
    isReprint?: boolean;
  }) => {
    const printableOrders = getPrintableOrders(ordersToPrint);
    const primaryOrder = printableOrders[0];
    if (!primaryOrder) throw new Error("No orders available to print.");
    const printerSettings = getPrinterSettings();

    await createPrintJob({
      orderId: primaryOrder.id,
      printType: "RECEIPT",
      payload: {
        orders: printableOrders,
        paymentMethod,
        receivedAmount,
        shopName,
        isReprint,
        paperSize: printerSettings.paperSize,
        receiptLanguage: printerSettings.receiptLanguage,
        queuedAt: new Date().toISOString(),
      },
      idempotencyKey: isReprint
        ? undefined
        : getReceiptIdempotencyKey(printableOrders, paymentMethod),
    });
  };

  const handleReprintPaymentReceipt = async (table: TableSession) => {
    setWorkingId(table.latestOrderId);
    try {
      const paidOrders = table.orders.filter(isPaidOrder);
      if (!paidOrders.length) {
        toast.error("No paid orders available to reprint");
        return;
      }

      const printableOrders = await Promise.all(
        paidOrders.map((order) => getOrderById(order.id).catch(() => order)),
      );
      const paymentMethod =
        printableOrders.find((order) => order.paymentMethod === "PROMPTPAY")?.paymentMethod ===
        "PROMPTPAY"
          ? "PROMPTPAY"
          : "CASH";
      const receivedAmount =
        paymentMethod === "CASH"
          ? printableOrders.reduce(
              (sum, order) =>
                sum + Number(order.receivedAmount ?? order.grandTotal ?? order.totalAmount ?? 0),
              0,
            )
          : undefined;

      await queueReceiptPrintJob({
        orders: printableOrders,
        paymentMethod,
        receivedAmount,
        isReprint: true,
      });
      toast.success("Payment receipt queued");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to reprint payment receipt"));
    } finally {
      setWorkingId(null);
    }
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
    reviewedOrders: Order[],
    shouldPrintReceipt: boolean,
  ) => {
    setOrders((previous) =>
      previous.map((order) => {
        const updated = payment.orders.find((result) => result.id === order.id);
        return updated ? { ...order, ...updated } : order;
      }),
    );

    if (shouldPrintReceipt) {
      const printableOrders = await Promise.all(
        reviewedOrders.map((order) => getOrderById(order.id).catch(() => order)),
      );
      await queueReceiptPrintJob({
        orders: printableOrders,
        paymentMethod: payment.paymentMethod,
        receivedAmount: payment.receivedAmount ?? undefined,
      });
      toast.success(`Payment confirmed for ${paymentTarget?.tableName} and receipt queued`);
    } else {
      toast.success(`Payment confirmed for ${paymentTarget?.tableName} without receipt`);
    }
  };

  const handlePrintSession = (table: TableSession) => {
    if (reprintTargetRef.current) return;
    reprintTargetRef.current = table.tableId;
    setReprintTarget({
      ...table,
      orders: [...new Map(table.orders.map((order) => [order.id, order])).values()],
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
        return (
          <div
            key={table.tableId}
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
                      {formatTime(table.paidAt ?? table.lastOrderTime)}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  {bill.paymentMethod && (
                    <>
                      <p className="text-xs text-muted-foreground">Total paid</p>
                      <p className="text-lg font-bold">{formatCurrency(bill.paid.total)}</p>
                      <p className="text-xs text-muted-foreground">{bill.paymentMethod}</p>
                    </>
                  )}
                  {bill.showAmountDue && (
                    <>
                      <p className="text-xs text-muted-foreground">
                        {table.payableOrders.length ? "Amount due" : "Total"}
                      </p>
                      <p className="text-lg font-bold">{formatCurrency(bill.due.total)}</p>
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
                          {formatTime(order.createdAt || "")}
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
                      <button
                        type="button"
                        onClick={() => handlePrintSession(table)}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-primary/10 px-2 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
                        disabled={reprintTarget?.tableId === table.tableId}
                      >
                        <Printer className="h-3 w-3" />
                        Reprint
                      </button>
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
                  <span className="text-xs font-semibold">Total paid</span>
                  <span className="font-mono text-sm font-bold">
                    {formatCurrency(bill.paid.total)}
                  </span>
                </div>
              )}
              {bill.showAmountDue && (
                <div className="flex justify-between border-t border-border/30 pt-1">
                  <span className="text-xs font-semibold">
                    {table.payableOrders.length ? "Amount due" : "Total"}
                  </span>
                  <span className="font-mono text-sm font-bold">
                    {formatCurrency(bill.due.total)}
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
                  disabled={workingId === table.latestOrderId || table.payableOrders.length === 0}
                >
                  <CheckCircle className="h-3 w-3" />
                  Confirm Payment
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
                    onClick={() => handleReprintPaymentReceipt(table)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
                    disabled={workingId === table.latestOrderId}
                  >
                    <Printer className="h-3 w-3" />
                    Reprint Receipt
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-3">
        <div>
          <h2 className="text-xl">Live Orders</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Table, takeaway, and delivery order tracking for {selectedOrderDate}
          </p>
        </div>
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
            onChange={(event) =>
              syncDateFilterFromValue(event.target.value || getTodayInputValue())
            }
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
          {usingMock && (
            <span className="rounded-full bg-warning/20 px-2 py-0.5 text-xs text-warning">
              Sample data
            </span>
          )}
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
            {usingMock && (
              <span className="inline-flex rounded-full bg-warning/20 px-2 py-0.5 text-xs text-warning">
                Sample data
              </span>
            )}
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          Showing: {formatSelectedDate(selectedOrderDate)} · {paymentFilterLabel} ·{" "}
          {orderStatusFilterLabel}
        </p>
      </div>

      {/* Content */}
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : tableGroups.length === 0 ? (
        <EmptyState
          title="No active orders"
          description="No orders matched the selected date, payment filter, and order status filter."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid w-full max-w-2xl grid-cols-1 gap-2 rounded-xl border border-border bg-muted/30 p-1 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setActiveOrderSection("TABLE")}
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
                {tableOrderGroups.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveOrderSection("TAKEAWAY")}
              className={`flex min-w-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                activeOrderSection === "TAKEAWAY"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="truncate">Takeaway Orders</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  activeOrderSection === "TAKEAWAY"
                    ? "bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground"
                }`}
              >
                {takeawayOrderGroups.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveOrderSection("ONLINE")}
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
                {onlineOrderGroups.length}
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

      {reprintTarget && requesterId && (
        <KitchenReprintDialog
          key={`${requesterId}:${reprintTarget.tableId}`}
          scope={`${requesterId}:${reprintTarget.tableId}`}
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
          onPaid={handlePaymentRecorded}
        />
      )}
    </div>
  );
}
