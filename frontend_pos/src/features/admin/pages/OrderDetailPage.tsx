import { OrderCustomer } from "../components/OrderCustomer";
import { useAuthStore } from "../../../stores/authStore";
import { ReceiptDialog } from "../components/ReceiptDialog";
import { StripeOrderPayment } from "../components/StripeOrderPayment";
import { RetailReturnForm } from "../components/RetailReturnForm";
import { LEGACY_BOX_FEE } from "../../../shared/legacyBoxFee";
import { queuePaymentReceipt } from "../lib/paymentReceipt";
import { CheckCircle, ChevronLeft, Clock, Globe, Plus, Printer, XCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  addOrderItem,
  cancelOrder,
  cancelOrderItems,
  listOrders,
  updateOrderDeliveryFee,
} from "../../../api/orderApi";
import type { OrderGroupPaymentResult } from "../../../api/paymentApi";
import { createPrintJob } from "../../../api/printJobApi";
import { getShopSettings } from "../../../api/settingsApi";
import { getCustomerMenu } from "../../../api/customerMenuApi";
import { ManualItemDialog } from "../components/ManualItemDialog";
import { needsItemOptions } from "../manualOrder";
import type { CustomerCartItem } from "../../customer/customerTypes";
import type { MenuItem, Order, OrderItemAddOn, OrderItemModifier } from "../../../types/domain";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { OrderGroupPaymentDialog } from "../components/OrderGroupPaymentDialog";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { StatusPill } from "../../../shared/ui/StatusPill";
import { getErrorMessage, isUncertainWrite } from "../../../utils/errors";
import { formatCurrency, formatDate, formatTime } from "../../../utils/format";
import { getPrinterSettings } from "../../../utils/printerSettings";
import { createAppSocket } from "../../../lib/socket";
import { connectOrderFeed, isOrder, mergeOrder, useOrderSnapshot } from "../lib/useOrderHistory";
import { formatOrderPaymentMethod, getOrderDisplaySummary } from "../lib/orderDisplaySummary";
import { useLanguage } from "../../../contexts/LanguageContext";

import { useStaffWorkflow } from "../layout/staffWorkflow";
import { isPaidOrder, isPayableOrder, isCancelledOrder } from "../lib/orderSessions";

const getActiveOrderItems = (order: Order) =>
  (order.items ?? []).filter((item) => item.status !== "CANCELLED");
const hasActiveOrderItems = (order: Order) => getActiveOrderItems(order).length > 0;
const getPrintableOrders = (orders: Order[]) =>
  orders
    .filter((order) => !isCancelledOrder(order))
    .map((order) => ({ ...order, items: getActiveOrderItems(order) }))
    .filter((order) => (order.items ?? []).length > 0);

export function OrderDetailPage() {
  const { timeZone } = useStaffWorkflow();
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  const navigate = useNavigate();
  const { language, setLanguage } = useLanguage();
  const [searchParams] = useSearchParams();
  const tableId = searchParams.get("tableId");
  const orderId = searchParams.get("orderId");
  const orderIds = searchParams.get("orderIds");
  const deliverySessionId = searchParams.get("deliverySessionId");

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [paymentAnchor, setPaymentAnchor] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelItemTarget, setCancelItemTarget] = useState<{
    order: Order;
    itemId: string;
    itemName: string;
  } | null>(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [shopName, setShopName] = useState("Your shop");
  const [deliveryFeeDraft, setDeliveryFeeDraft] = useState("");
  const [deliveryFeeSaving, setDeliveryFeeSaving] = useState(false);
  const [deliverySlipPrinting, setDeliverySlipPrinting] = useState(false);
  const [receiptOrderId, setReceiptOrderId] = useState<string | null>(null);
  const [addItemOrder, setAddItemOrder] = useState<Order | null>(null);
  const [addItemMode, setAddItemMode] = useState<"MENU_ITEM" | "CUSTOM">("MENU_ITEM");
  const [menuSearch, setMenuSearch] = useState("");
  const [selectedMenuItemId, setSelectedMenuItemId] = useState("");
  const [addItemQuantity, setAddItemQuantity] = useState("1");
  const [addItemNote, setAddItemNote] = useState("");
  const [customItemName, setCustomItemName] = useState("");
  const [customItemUnitPrice, setCustomItemUnitPrice] = useState("");
  const [customItemReason, setCustomItemReason] = useState("");
  const [customPrintToKitchen, setCustomPrintToKitchen] = useState(false);
  const [choosingOptions, setChoosingOptions] = useState(false);
  const [menuError, setMenuError] = useState(false);
  const [menuAttempt, setMenuAttempt] = useState(0);
  const [addItemSubmitting, setAddItemSubmitting] = useState(false);

  const fetchGroup = useCallback(() => {
    if (orderIds || orderId) return listOrders({ orderIds: orderIds || orderId! });
    if (tableId) return listOrders({ tableId, status: "OPEN", paymentStatus: "UNPAID" });
    if (deliverySessionId)
      return listOrders({ deliverySessionId, status: "OPEN", paymentStatus: "UNPAID" });
    return Promise.resolve([]);
  }, [orderIds, orderId, tableId, deliverySessionId]);
  const {
    orders,
    loading,
    loadError,
    apply,
    recordPayment,
    loadOrders: loadData,
  } = useOrderSnapshot(fetchGroup);

  useEffect(() => {
    let active = true;
    if (!addItemOrder) return;
    setMenuError(false);
    void getCustomerMenu()
      .then(({ items, categories }) => {
        if (!active) return;
        const byId = new Map(categories.map((category) => [category.id, category]));
        setMenuItems(items.map((item) => ({ ...item, category: byId.get(item.categoryId) })));
      })
      .catch(() => {
        if (active) setMenuError(true);
      });
    return () => {
      active = false;
    };
  }, [addItemOrder, menuAttempt]);

  useEffect(() => {
    let active = true;
    getShopSettings()
      .then((settings) => {
        if (active) setShopName(settings.name);
      })
      .catch(() => {
        /* keep default shop name */
      });
    return () => {
      active = false;
    };
  }, []);

  const queueDeliverySlipPrintJob = async (ordersToPrint: Order[]) => {
    const printableOrders = getPrintableOrders(ordersToPrint);
    const primaryOrder = printableOrders[0];
    if (!primaryOrder) throw new Error("No orders available to print.");
    const printerSettings = getPrinterSettings();

    await createPrintJob({
      orderId: primaryOrder.id,
      printType: "DELIVERY_SLIP",
      payload: {
        orders: printableOrders,
        shopName,
        paperSize: printerSettings.paperSize,
        kitchenLanguage: printerSettings.kitchenLanguage,
        queuedAt: new Date().toISOString(),
      },
    });
  };

  // Real-time socket listeners
  useEffect(() => {
    const socket = createAppSocket({
      label: "admin-order-detail",
    });

    socket.on("order-created", (incoming: unknown) => {
      if (!isOrder(incoming)) return;
      if (
        (tableId && incoming.tableId === tableId) ||
        (deliverySessionId && incoming.deliverySessionId === deliverySessionId)
      )
        apply((rows) => mergeOrder(rows, incoming, true));
    });
    socket.on("order-updated", (incoming: unknown) => {
      if (isOrder(incoming)) apply((rows) => mergeOrder(rows, incoming, false));
    });
    socket.on("payment-confirmed", recordPayment);
    return connectOrderFeed(socket, loadData);
  }, [apply, recordPayment, tableId, deliverySessionId, loadData]);

  // Filter orders based on route params
  const displayOrders = useMemo(() => {
    let filtered = orders;
    const selectedOrderIds = orderIds
      ?.split(",")
      .map((id) => id.trim())
      .filter(Boolean);

    if (selectedOrderIds?.length) {
      filtered = filtered.filter((o) => selectedOrderIds.includes(o.id));
    } else if (tableId) {
      filtered = filtered.filter(
        (o) =>
          (o.tableId === tableId || o.table?.id === tableId) &&
          isPayableOrder(o) &&
          hasActiveOrderItems(o),
      );
    } else if (deliverySessionId) {
      filtered = filtered.filter(
        (o) =>
          (o.deliverySessionId === deliverySessionId || o.id === deliverySessionId) &&
          isPayableOrder(o) &&
          hasActiveOrderItems(o),
      );
    } else if (orderId) {
      filtered = filtered.filter((o) => o.id === orderId);
    }

    return filtered.sort(
      (a, b) => new Date(b.createdAt || "").getTime() - new Date(a.createdAt || "").getTime(),
    );
  }, [deliverySessionId, orders, tableId, orderId, orderIds]);

  const currentTable = useMemo(
    () =>
      tableId && orders.length > 0
        ? (orders.find((o) => o.tableId === tableId || o.table?.id === tableId)?.table?.name ??
          orders.find((o) => o.tableNumber === tableId)?.tableNumber)
        : null,
    [tableId, orders],
  );

  const currentDeliveryCode = useMemo(
    () =>
      deliverySessionId && orders.length > 0
        ? orders.find((o) => o.deliverySessionId === deliverySessionId)?.deliverySessionCode
        : null,
    [deliverySessionId, orders],
  );

  const deliveryOrder = useMemo(
    () =>
      displayOrders.find(
        (order) => order.orderType === "DELIVERY" && Number(order.deliveryFee ?? 0) > 0,
      ) ?? displayOrders.find((order) => order.orderType === "DELIVERY"),
    [displayOrders],
  );

  const takeawayOrder = useMemo(
    () => displayOrders.find((order) => order.orderType === "TAKEAWAY"),
    [displayOrders],
  );

  useEffect(() => {
    setDeliveryFeeDraft(String(Number(deliveryOrder?.deliveryFee ?? 0)));
  }, [deliveryOrder]);

  const payableDisplayOrders = useMemo(
    () => displayOrders.filter((order) => isPayableOrder(order)),
    [displayOrders],
  );
  const paidDisplayOrders = useMemo(
    () => displayOrders.filter((order) => isPaidOrder(order)),
    [displayOrders],
  );
  const bill = getOrderDisplaySummary(payableDisplayOrders, paidDisplayOrders);
  // Direct links from the register and activity log select just one order.
  const partialGroup = Boolean((orderId || orderIds) && bill.history.grouped);
  const shownTotal = partialGroup ? bill.history.amount : bill.due.total;
  const totalLabel = partialGroup
    ? "Selected orders"
    : payableDisplayOrders.length
      ? "Amount due"
      : "Total";

  const getName = (
    value?: {
      name?: string;
      nameEn?: string;
      nameMy?: string;
      nameTh?: string;
    } | null,
  ) => {
    if (!value) return "";
    if (language === "MM") return value.nameMy || value.nameEn || value.name || value.nameTh || "";
    if (language === "TH") return value.nameTh || value.nameEn || value.name || value.nameMy || "";
    return value.nameEn || value.name || value.nameMy || value.nameTh || "";
  };

  const getOrderItemName = (item: NonNullable<Order["items"]>[number]) =>
    (item.soldSku &&
      getName({
        nameEn: item.soldNameEn ?? "",
        nameMy: item.soldNameMy ?? "",
        nameTh: item.soldNameTh ?? "",
      })) ||
    getName(item.menuItem) ||
    item.manualName ||
    getName(item) ||
    "Item";

  const getAddOnPrice = (entry: OrderItemAddOn) => Number(entry.price ?? entry.addOn?.price ?? 0);

  const getModifierPrice = (entry: OrderItemModifier) =>
    Number(entry.extraPrice ?? entry.modifierOption?.extraPrice ?? 0);

  const getOrderNote = (order: Order) => order.orderNote?.trim() || null;

  const getFreeOptions = (item: NonNullable<Order["items"]>[number]) => {
    const freeAddOns =
      item.addOns
        ?.filter((entry) => getAddOnPrice(entry) <= 0)
        .map((entry) => getName(entry.addOn))
        .filter(Boolean) ?? [];

    const freeModifiers =
      item.modifiers
        ?.filter((entry) => getModifierPrice(entry) <= 0)
        .map((entry) => getName(entry.modifierOption))
        .filter(Boolean) ?? [];

    return [item.options, ...freeModifiers, ...freeAddOns].filter(Boolean).join(", ");
  };

  const getPaidExtras = (item: NonNullable<Order["items"]>[number]) => {
    const modifiers =
      item.modifiers
        ?.map((entry) => ({ name: getName(entry.modifierOption), price: getModifierPrice(entry) }))
        .filter((entry) => entry.name && entry.price > 0) ?? [];

    const addOns =
      item.addOns
        ?.map((entry) => ({ name: getName(entry.addOn), price: getAddOnPrice(entry) }))
        .filter((entry) => entry.name && entry.price > 0) ?? [];

    return [...modifiers, ...addOns];
  };

  const getBoxFee = (item: NonNullable<Order["items"]>[number]) =>
    Number(
      item.boxFeeTotal ??
        (item.menuItem?.boxFeeEnabled ? (item.menuItem?.boxFee ?? LEGACY_BOX_FEE) : 0),
    );

  const handlePaymentRecorded = async (
    payment: OrderGroupPaymentResult,
    _reviewedOrders: Order[],
    shouldPrintReceipt: boolean,
  ) => {
    recordPayment(payment);

    if (shouldPrintReceipt) {
      await queuePaymentReceipt(payment.orders);
      toast.success(`Payment confirmed via ${payment.paymentMethod} and receipt queued`);
    } else {
      toast.success(`Payment confirmed via ${payment.paymentMethod} without receipt`);
    }

    if (
      (tableId || deliverySessionId) &&
      payableDisplayOrders.every((order) => payment.orderIds.includes(order.id))
    ) {
      setTimeout(() => navigate(-1), 1500);
    }
  };

  const handleSaveDeliveryFee = async () => {
    if (!deliveryOrder) return;

    const nextDeliveryFee = Number(deliveryFeeDraft);
    if (!Number.isFinite(nextDeliveryFee) || nextDeliveryFee < 0) {
      toast.error("Delivery fee must be a valid number");
      return;
    }

    setDeliveryFeeSaving(true);
    try {
      await updateOrderDeliveryFee(deliveryOrder.id, nextDeliveryFee);
      await loadData();
      toast.success("Delivery fee updated");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update delivery fee"));
    } finally {
      setDeliveryFeeSaving(false);
    }
  };

  const handlePrintPendingDeliverySlip = async () => {
    if (!deliveryOrder || deliverySlipPrinting) return;

    setDeliverySlipPrinting(true);
    try {
      await queueDeliverySlipPrintJob(
        payableDisplayOrders.length > 0 ? payableDisplayOrders : [deliveryOrder],
      );
      toast.success("Delivery slip queued");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to print delivery slip"));
    } finally {
      setDeliverySlipPrinting(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!cancelTarget) return;

    setCancelSubmitting(true);
    try {
      const updated = await cancelOrder(cancelTarget.id);
      if (deliverySessionId) {
        await loadData();
      } else {
        apply((rows) => mergeOrder(rows, updated, false));
      }
      toast.success("Order cancelled");
      setCancelTarget(null);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to cancel order"));
    } finally {
      setCancelSubmitting(false);
    }
  };

  const openAddItem = (order: Order) => {
    setAddItemOrder(order);
    setMenuItems([]);
    setChoosingOptions(false);
    setAddItemMode("MENU_ITEM");
    setMenuSearch("");
    setSelectedMenuItemId("");
    setAddItemQuantity("1");
    setAddItemNote("");
    setCustomItemName("");
    setCustomItemUnitPrice("");
    setCustomItemReason("");
    setCustomPrintToKitchen(false);
  };

  const filteredMenuItems = useMemo(() => {
    const query = menuSearch.trim().toLowerCase();
    return menuItems
      .filter((item) => item.isActive !== false)
      .filter((item) => {
        if (!query) return true;
        return [
          item.nameEn,
          item.nameMy,
          item.nameTh,
          item.category?.nameEn,
          item.sku,
          item.barcode,
          item.variantSize,
          item.variantColor,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .slice(0, 30);
  }, [menuItems, menuSearch]);

  const selectedMenuItem = useMemo(
    () => menuItems.find((item) => item.id === selectedMenuItemId) ?? null,
    [menuItems, selectedMenuItemId],
  );

  const hasOptions =
    addItemMode === "MENU_ITEM" && !!selectedMenuItem && needsItemOptions(selectedMenuItem);
  const availableUnits = selectedMenuItem?.hasStockTracking ? (selectedMenuItem.stock ?? 0) : null;
  const exceedsStock =
    availableUnits !== null && (hasOptions ? 1 : Number(addItemQuantity)) > availableUnits;
  const handleAddItemToOrder = async (line?: CustomerCartItem) => {
    if (!addItemOrder || addItemSubmitting) return;
    if (hasOptions && !line) {
      setChoosingOptions(true);
      return;
    }

    if (isPaidOrder(addItemOrder)) {
      toast.error("This order is already paid. Reopen or create a new order before adding items.");
      return;
    }

    const quantity = line?.quantity ?? Number(addItemQuantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      toast.error("Quantity must be greater than 0");
      return;
    }

    setAddItemSubmitting(true);
    try {
      const updated =
        addItemMode === "MENU_ITEM"
          ? await addOrderItem(addItemOrder.id, {
              type: "MENU_ITEM",
              menuItemId: selectedMenuItemId,
              quantity,
              addOnIds: line?.addOnIds,
              modifierOptionIds: line?.modifierOptionIds,
              customerNote: (line?.note ?? addItemNote).trim() || null,
            })
          : await addOrderItem(addItemOrder.id, {
              type: "CUSTOM",
              name: customItemName.trim(),
              quantity,
              unitPrice: Number(customItemUnitPrice),
              reason: customItemReason.trim() || null,
              printToKitchen: customPrintToKitchen,
            });

      apply((rows) => mergeOrder(rows, updated, false));
      toast.success("Item added to order");
      setAddItemOrder(null);
    } catch (error) {
      if (isUncertainWrite(error)) {
        // A committed addition may already have changed inventory and printed.
        setAddItemOrder(null);
        toast.error(
          "Item status unknown. Check the refreshed bill and kitchen ticket before adding it again.",
          { duration: 9000 },
        );
        await loadData();
      } else toast.error(getErrorMessage(error, "Unable to add item"));
    } finally {
      setAddItemSubmitting(false);
    }
  };

  const handleCancelOrderItem = async () => {
    if (!cancelItemTarget) return;

    setCancelSubmitting(true);
    try {
      const updated = await cancelOrderItems(cancelItemTarget.order.id, [cancelItemTarget.itemId]);
      if (deliverySessionId) {
        await loadData();
      } else {
        apply((rows) => mergeOrder(rows, updated, false));
      }
      toast.success(`${cancelItemTarget.itemName} cancelled`);
      setCancelItemTarget(null);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to cancel item"));
    } finally {
      setCancelSubmitting(false);
    }
  };
  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b border-border bg-card sticky top-0 z-10 shadow-sm">
        <div className="flex items-center justify-between p-4">
          <div className="flex items-center gap-4">
            <button onClick={() => navigate(-1)} className="rounded-lg p-2 hover:bg-muted">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-2xl font-semibold">
                {tableId && currentTable
                  ? `Orders - ${currentTable}`
                  : deliverySessionId
                    ? `Delivery ${currentDeliveryCode || ""}`.trim()
                    : "Order Details"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {displayOrders.length} order{displayOrders.length !== 1 ? "s" : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const order = ["MM", "EN", "TH"] as const;
              const index = order.indexOf(language);
              setLanguage(order[(index + 1) % order.length]);
            }}
            className="flex items-center gap-1 rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-muted"
            aria-label="Change language"
          >
            <Globe className="h-4 w-4" />
            {language}
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="p-6">
        {loadError ? (
          <div role="alert" className="rounded-xl border border-border bg-card p-4">
            {loadError}{" "}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => void loadData()}
            >
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <Skeleton key={i} className="h-32" />
            ))}
          </div>
        ) : displayOrders.length === 0 ? (
          <EmptyState
            title="No orders"
            description={
              tableId
                ? "This table has no active orders."
                : deliverySessionId
                  ? "This delivery session has no active orders."
                  : "No orders found."
            }
            action={
              <button
                onClick={() => navigate(-1)}
                className="mt-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
              >
                Go Back
              </button>
            }
          />
        ) : (
          <div className="mx-auto max-w-2xl space-y-4 pb-32">
            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
                <div>
                  <p className="text-sm text-muted-foreground">
                    {tableId
                      ? "Table session"
                      : deliverySessionId
                        ? "Delivery session"
                        : "Order detail"}
                  </p>
                  <h2 className="mt-1 text-2xl font-semibold">
                    {tableId
                      ? currentTable || "Active table"
                      : deliverySessionId
                        ? `Delivery ${currentDeliveryCode || ""}`.trim()
                        : displayOrders[0]?.orderNumber || "Order"}
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{bill.paid.itemCount + bill.due.itemCount} items</span>
                    <span>•</span>
                    <span>
                      {displayOrders.length} order{displayOrders.length !== 1 ? "s" : ""}
                    </span>
                    <span>•</span>
                    <span>{formatTime(displayOrders[0]?.createdAt || "", "en-GB", timeZone)}</span>
                  </div>
                </div>
                <div className="text-right">
                  {bill.paymentMethod && (
                    <>
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">
                        Total paid
                      </p>
                      <p className="text-3xl font-bold">{formatCurrency(bill.paid.total)}</p>
                      <p className="text-sm text-muted-foreground">{bill.paymentMethod}</p>
                    </>
                  )}
                  {bill.showAmountDue && (
                    <>
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">
                        {totalLabel}
                      </p>
                      <p className="text-3xl font-bold">{formatCurrency(shownTotal)}</p>
                    </>
                  )}
                </div>
              </div>

              <div className="mt-5">
                {deliveryOrder && deliveryOrder.paymentStatus === "UNPAID" && (
                  <div className="mb-5 rounded-xl border border-border/70 bg-muted/40 p-4 text-sm">
                    <p className="font-semibold">Delivery Info</p>
                    <div className="mt-2 space-y-1 text-muted-foreground">
                      <div className="flex justify-between gap-4">
                        <span>Name</span>
                        <span className="text-right font-medium text-foreground">
                          {deliveryOrder.customerName || "-"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span>Address</span>
                        <span className="max-w-[65%] text-right font-medium text-foreground">
                          {deliveryOrder.deliveryAddress || "-"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span>Delivery fee</span>
                        <span className="text-right font-medium text-foreground">
                          {formatCurrency(bill.due.deliveryFee)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span>
                          {partialGroup
                            ? totalLabel
                            : payableDisplayOrders.some((o) => o.splitBillId)
                              ? "Remaining balance"
                              : "Final total"}
                        </span>
                        <span className="text-right font-semibold text-foreground">
                          {formatCurrency(shownTotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {takeawayOrder && (
                  <div className="mb-5 rounded-xl border border-border/70 bg-muted/40 p-4 text-sm">
                    <p className="font-semibold">Counter / takeaway details</p>
                    <div className="mt-2 space-y-1 text-muted-foreground">
                      <div className="flex justify-between gap-4">
                        <span>Name</span>
                        <span className="text-right font-medium text-foreground">
                          {takeawayOrder.customerName || "-"}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {deliveryOrder && deliveryOrder.paymentStatus === "UNPAID" && (
                  <div className="mb-5 rounded-xl border border-border/70 bg-card p-4 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold">Delivery Fee</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Update this before payment confirmation if the address changes.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handlePrintPendingDeliverySlip}
                        disabled={deliverySlipPrinting}
                        className="rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {deliverySlipPrinting ? "Printing..." : "Print Delivery Slip"}
                      </button>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={deliveryFeeDraft}
                        onChange={(event) => setDeliveryFeeDraft(event.target.value)}
                        className="w-28 rounded-lg border border-border bg-background px-3 py-2"
                      />
                      <button
                        type="button"
                        onClick={handleSaveDeliveryFee}
                        disabled={deliveryFeeSaving}
                        className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-60"
                      >
                        {deliveryFeeSaving ? "Saving..." : "Save Fee"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-5">
                  {displayOrders.map((order, orderIndex) => {
                    const isPaid = isPaidOrder(order);

                    return (
                      <div
                        key={order.id}
                        className={`pb-5 ${
                          orderIndex !== displayOrders.length - 1
                            ? "border-b border-dashed border-border"
                            : ""
                        } ${isPaid ? "opacity-60" : ""}`}
                      >
                        {/* Order Header */}
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="font-mono text-sm font-bold">{order.orderNumber}</h3>

                            <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock className="h-3 w-3" />
                              <span>{formatDate(order.createdAt || "", "en-GB", timeZone)}</span>
                              <span>•</span>
                              <span>{formatTime(order.createdAt || "", "en-GB", timeZone)}</span>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1">
                            <StatusPill
                              label={order.status ?? "OPEN"}
                              tone={
                                order.status === "CANCELLED"
                                  ? "danger"
                                  : order.status === "READY"
                                    ? "warning"
                                    : order.status === "COMPLETED"
                                      ? "success"
                                      : "info"
                              }
                            />

                            <StatusPill
                              label={order.paymentStatus ?? "UNPAID"}
                              tone={isPaid ? "success" : "neutral"}
                            />
                            {isPaid && (
                              <span className="text-xs text-muted-foreground">
                                {formatOrderPaymentMethod(order.paymentMethod)}
                              </span>
                            )}
                          </div>
                        </div>

                        {isAdmin && <OrderCustomer orderId={order.id} />}
                        {order.stripePayments?.[0] && (
                          <StripeOrderPayment
                            id={order.id}
                            status={order.stripePayments[0].status}
                            onSaved={loadData}
                          />
                        )}
                        {getOrderNote(order) && (
                          <div className="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                              Order note
                            </span>
                            <p className="mt-1 leading-6 text-foreground">{getOrderNote(order)}</p>
                          </div>
                        )}

                        {/* Items */}
                        <div className="mt-4 space-y-2">
                          {(tableId || deliverySessionId
                            ? getActiveOrderItems(order)
                            : (order.items ?? [])
                          ).map((item, index) => {
                            const quantity = Number(item.quantity || 0);
                            const baseTotal =
                              Number(item.unitPrice || item.menuItem?.price || 0) * quantity;
                            const boxFeeTotal = getBoxFee(item) * quantity;
                            const freeOptions = getFreeOptions(item);
                            const paidExtras = getPaidExtras(item);
                            const itemCancelled = item.status === "CANCELLED";
                            const itemName = getOrderItemName(item);

                            return (
                              <div
                                key={item.id ?? `${order.id}-${index}`}
                                className="border-b border-dashed border-border/50 pb-2 last:border-b-0"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div>
                                    <p className="text-sm font-medium">
                                      {item.quantity}x {itemName}
                                    </p>
                                    {item.manualName && !item.menuItemId && (
                                      <span
                                        className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                          item.manualPrintToKitchen
                                            ? "bg-primary/10 text-primary"
                                            : "bg-muted text-muted-foreground"
                                        }`}
                                      >
                                        {item.manualPrintToKitchen
                                          ? "Kitchen custom"
                                          : "Receipt only"}
                                      </span>
                                    )}
                                  </div>
                                  <p className="whitespace-nowrap text-sm font-semibold">
                                    {formatCurrency(baseTotal)}
                                  </p>
                                </div>
                                {freeOptions && (
                                  <div className="mt-1 flex items-start justify-between gap-3 pl-3 text-xs text-muted-foreground">
                                    <span>{freeOptions}</span>
                                    <span className="whitespace-nowrap">{formatCurrency(0)}</span>
                                  </div>
                                )}
                                {boxFeeTotal > 0 && (
                                  <div className="mt-1 flex items-start justify-between gap-3 pl-3 text-xs">
                                    <span>Box fee</span>
                                    <span className="whitespace-nowrap font-medium">
                                      {formatCurrency(boxFeeTotal)}
                                    </span>
                                  </div>
                                )}
                                {paidExtras.map((entry) => (
                                  <div
                                    key={`${item.id ?? `${order.id}-${index}`}-${entry.name}`}
                                    className="mt-1 flex items-start justify-between gap-3 pl-3 text-xs"
                                  >
                                    <span>{entry.name}</span>
                                    <span className="whitespace-nowrap font-medium">
                                      {formatCurrency(entry.price * quantity)}
                                    </span>
                                  </div>
                                ))}
                                {!itemCancelled && Number(item.discountAmount) > 0 && (
                                  <div className="mt-1 flex justify-between gap-3 pl-3 text-xs text-primary">
                                    <span>Discount</span>
                                    <span>{formatCurrency(-Number(item.discountAmount))}</span>
                                  </div>
                                )}
                                {item.customerNote && (
                                  <p className="mt-1 pl-3 text-xs font-medium text-muted-foreground">
                                    Note: {item.customerNote}
                                  </p>
                                )}
                                {isPaid &&
                                  !itemCancelled &&
                                  !isCancelledOrder(order) &&
                                  item.id &&
                                  item.soldSku &&
                                  item.trackedAtSale &&
                                  item.sendToKitchen === false && (
                                    <RetailReturnForm
                                      orderId={order.id}
                                      item={item}
                                      onSaved={loadData}
                                    />
                                  )}
                                {itemCancelled ? (
                                  <span className="mt-2 inline-flex rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                                    Cancelled
                                  </span>
                                ) : (
                                  !isPaid &&
                                  order.status !== "CANCELLED" &&
                                  item.id && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCancelItemTarget({
                                          order,
                                          itemId: item.id as string,
                                          itemName,
                                        })
                                      }
                                      className="mt-2 text-xs font-medium text-destructive hover:underline"
                                    >
                                      Cancel item
                                    </button>
                                  )
                                )}{" "}
                              </div>
                            );
                          })}
                        </div>

                        {/* Small Order Total */}
                        <div className="mt-4 flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">Order Total</span>

                          <span className="font-bold">
                            {formatCurrency(order.grandTotal || order.totalAmount || 0)}
                          </span>
                        </div>

                        {!isPaid && order.status !== "CANCELLED" && (
                          <div className="mt-3 flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => openAddItem(order)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Add Item
                            </button>
                            <button
                              type="button"
                              onClick={() => setCancelTarget(order)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/20"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Cancel this order
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 space-y-2 border-t border-border pt-4">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Items Total</span>
                  <span className="font-semibold">
                    {formatCurrency(bill.paid.subtotal + bill.due.subtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Delivery Fee</span>
                  <span className="font-semibold">
                    {formatCurrency(bill.paid.deliveryFee + bill.due.deliveryFee)}
                  </span>
                </div>
                {bill.paymentMethod && (
                  <div className="flex justify-between text-lg font-semibold">
                    <span>Total paid</span>
                    <span>{formatCurrency(bill.paid.total)}</span>
                  </div>
                )}
                {bill.showAmountDue && (
                  <div className="flex justify-between text-lg font-semibold">
                    <span>{totalLabel}</span>
                    <span>{formatCurrency(shownTotal)}</span>
                  </div>
                )}
              </div>

              {payableDisplayOrders.length === 0 && paidDisplayOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setReceiptOrderId(paidDisplayOrders[0]!.id)}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-base font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Printer className="h-5 w-5" />
                  Receipts
                </button>
              )}

              {payableDisplayOrders.length > 0 && (
                <button
                  onClick={() => {
                    setPaymentAnchor(payableDisplayOrders[0]!.id);
                  }}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-success px-4 py-3 text-base font-semibold text-white hover:bg-success/90"
                >
                  <CheckCircle className="h-5 w-5" />
                  {payableDisplayOrders.some((o) => o.splitBillId)
                    ? "Continue split payment"
                    : partialGroup
                      ? "Review full bill"
                      : "Confirm Payment"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {receiptOrderId && (
        <ReceiptDialog
          key={receiptOrderId}
          orderId={receiptOrderId}
          onClose={() => setReceiptOrderId(null)}
        />
      )}
      {paymentAnchor && (
        <OrderGroupPaymentDialog
          anchorOrderId={paymentAnchor}
          title={
            tableId
              ? `Pay ${currentTable || "table"}`
              : deliverySessionId
                ? `Pay Delivery ${currentDeliveryCode || ""}`.trim()
                : "Confirm Payment"
          }
          onClose={() => setPaymentAnchor(null)}
          onReconcile={loadData}
          onPaid={handlePaymentRecorded}
        />
      )}

      {addItemOrder && choosingOptions && selectedMenuItem && (
        <ManualItemDialog
          item={selectedMenuItem}
          busy={addItemSubmitting}
          orderType={
            addItemOrder.orderType === "TAKEAWAY" || addItemOrder.orderType === "DELIVERY"
              ? addItemOrder.orderType
              : "DINE_IN"
          }
          maxQuantity={availableUnits}
          onSave={handleAddItemToOrder}
          onClose={() => setChoosingOptions(false)}
        />
      )}
      {addItemOrder && !choosingOptions && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-card shadow-xl">
            <div className="border-b border-border px-5 py-4">
              <h2 className="text-lg font-semibold">Add Item to Order</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {addItemOrder.orderNumber || "Order"} total will update immediately.
              </p>
            </div>

            <div className="space-y-4 p-5">
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-1">
                <button
                  type="button"
                  onClick={() => setAddItemMode("MENU_ITEM")}
                  className={`rounded-md px-3 py-2 text-sm font-medium ${
                    addItemMode === "MENU_ITEM"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Catalog item
                </button>
                <button
                  type="button"
                  onClick={() => setAddItemMode("CUSTOM")}
                  className={`rounded-md px-3 py-2 text-sm font-medium ${
                    addItemMode === "CUSTOM"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Custom Charge
                </button>
              </div>

              {addItemMode === "MENU_ITEM" ? (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="add-catalog-search" className="text-sm font-medium">
                      Search catalog
                    </label>
                    <input
                      id="add-catalog-search"
                      type="text"
                      value={menuSearch}
                      onChange={(event) => {
                        setMenuSearch(event.target.value);
                        setSelectedMenuItemId("");
                      }}
                      placeholder="Search by name, SKU, barcode or variant"
                      className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                    />
                  </div>
                  <div>
                    {menuError && (
                      <p role="alert">
                        Could not load catalog.{" "}
                        <button
                          type="button"
                          className="underline"
                          onClick={() => setMenuAttempt((n) => n + 1)}
                        >
                          Retry
                        </button>
                      </p>
                    )}
                    <label htmlFor="add-catalog-item" className="text-sm font-medium">
                      Item
                    </label>
                    <select
                      id="add-catalog-item"
                      value={selectedMenuItemId}
                      onChange={(event) => setSelectedMenuItemId(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                    >
                      <option value="">Select item</option>
                      {filteredMenuItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {[item.nameEn, item.variantSize, item.variantColor, item.sku]
                            .filter(Boolean)
                            .join(" · ")}{" "}
                          - {formatCurrency(Number(item.price))}
                          {item.hasStockTracking && item.stock != null
                            ? ` - stock ${item.stock}`
                            : ""}
                        </option>
                      ))}
                    </select>
                    {selectedMenuItem && selectedMenuItem.isAvailable === false && (
                      <p className="mt-1 text-xs text-destructive">This item is unavailable.</p>
                    )}
                    {exceedsStock && (
                      <p className="mt-1 text-xs text-destructive">
                        Only {availableUnits} left in stock.
                      </p>
                    )}
                  </div>
                  {!hasOptions && (
                    <div>
                      <label className="text-sm font-medium">Optional note</label>
                      <input
                        type="text"
                        value={addItemNote}
                        onChange={(event) => setAddItemNote(event.target.value)}
                        placeholder="Customer requested after ordering"
                        className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-medium">Name / description</label>
                    <input
                      type="text"
                      value={customItemName}
                      onChange={(event) => setCustomItemName(event.target.value)}
                      placeholder="Gift wrapping or service charge"
                      className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Unit price</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={customItemUnitPrice}
                      onChange={(event) => setCustomItemUnitPrice(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Reason / note</label>
                    <input
                      type="text"
                      value={customItemReason}
                      onChange={(event) => setCustomItemReason(event.target.value)}
                      placeholder="Customer requested after ordering"
                      className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                    />
                  </div>
                  <label className="flex items-start gap-3 rounded-lg border border-border px-3 py-2 text-sm">
                    <input
                      type="checkbox"
                      disabled={addItemOrder.automaticKitchen === false}
                      checked={customPrintToKitchen}
                      onChange={(event) => setCustomPrintToKitchen(event.target.checked)}
                      className="mt-1 h-4 w-4"
                    />
                    <span>
                      <span className="block font-medium">Send to kitchen</span>
                      <span className="block text-xs text-muted-foreground">
                        Turn this on when the kitchen needs to prepare this item. Leave it off for
                        charges like broken cup.
                      </span>
                    </span>
                  </label>
                  <div className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                    {addItemOrder.automaticKitchen === false
                      ? "This order has no kitchen tickets. Custom items still update the bill and receipt."
                      : "Custom items update the bill and receipt. Only checked items go to the kitchen."}
                  </div>
                </div>
              )}

              {!hasOptions && (
                <div>
                  <label className="text-sm font-medium">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={addItemQuantity}
                    onChange={(event) => setAddItemQuantity(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  />
                </div>
              )}

              {isPaidOrder(addItemOrder) && (
                <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
                  This order is already paid. Add Item is disabled to avoid changing a paid receipt.
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
              <button
                type="button"
                onClick={() => setAddItemOrder(null)}
                className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleAddItemToOrder()}
                disabled={
                  addItemSubmitting ||
                  isPaidOrder(addItemOrder) ||
                  (addItemMode === "MENU_ITEM" &&
                    (!selectedMenuItem || selectedMenuItem.isAvailable === false || exceedsStock))
                }
                className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
              >
                {addItemSubmitting ? "Adding..." : hasOptions ? "Choose options" : "Add to Order"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!cancelItemTarget}
        title="Cancel this item?"
        description={
          cancelItemTarget
            ? `This will cancel ${cancelItemTarget.itemName} only. The rest of the order will continue.`
            : "This will cancel only the selected item."
        }
        confirmText="Cancel item"
        isBusy={cancelSubmitting}
        onCancel={() => setCancelItemTarget(null)}
        onConfirm={handleCancelOrderItem}
      />
      <ConfirmDialog
        open={!!cancelTarget}
        title="Cancel this order?"
        description={
          cancelTarget
            ? `This will cancel ${cancelTarget.orderNumber || cancelTarget.code || "this order"}. This action cannot be undone.`
            : "This action cannot be undone."
        }
        confirmText="Cancel order"
        isBusy={cancelSubmitting}
        onCancel={() => setCancelTarget(null)}
        onConfirm={handleCancelOrder}
      />
    </div>
  );
}
