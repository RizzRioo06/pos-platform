import { LEGACY_BOX_FEE } from "../../../shared/legacyBoxFee";
import { getDeliveryFee } from "../../../api/settingsApi";
import { useCustomerTableSelection } from "../useCustomerTableSelection";
import type { PendingCustomerOrder } from "../customerDrafts";
import { CheckCircle2 } from "lucide-react";
import axios from "axios";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { createOrder, type StockConflictResponse } from "../../../api/orderApi";
import { getMenuItemModifiers } from "../../../api/modifierApi";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { useCustomerCart } from "../CustomerCartContext";
import type { CustomerOrderType } from "../customerTypes";
import { CustomerEmptyState } from "../components/CustomerEmptyState";
import { CustomerHeader } from "../components/CustomerHeader";
import { CustomerShell } from "../components/CustomerShell";
import { StickyCheckoutFooter } from "../components/StickyCheckoutFooter";
import { getCustomerText } from "../customerI18n";
import {
  getDeliverySession,
  getDeliverySessionDetails,
  rememberDeliverySessionOrder,
} from "../deliverySession";
import { rememberCustomerSessionOrder, rememberSubmittedOrder } from "../customerSessionOrders";
import { getLocalizedName, shouldApplyBoxFee } from "../customerTypes";
import { getCustomerMenuDetailPath, getCustomerMenuPath } from "../customerSessionOrders";
import { useLanguage } from "../../../contexts/LanguageContext";

export function CustomerCheckoutPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { language } = useLanguage();
  const {
    cart,
    table,
    tableId,
    orderMode,
    orderSource,
    store,
    draft,
    draftKey,
    identity,
    orderingReady,
    applyStockConflicts,
  } = useCustomerCart();
  const routeTableMismatch = Boolean(
    searchParams.get("tableId") && searchParams.get("tableId") !== identity?.tableId,
  );
  const checkoutState =
    (location.state as {
      orderMode?: CustomerOrderType;
      orderNote?: string;
      draftKey?: string;
    } | null) ?? null;
  const checkoutTableMismatch =
    routeTableMismatch ||
    Boolean(
      (checkoutState?.draftKey && checkoutState.draftKey !== draftKey) ||
      (checkoutState?.orderMode && checkoutState.orderMode !== identity?.mode) ||
      (location.pathname.startsWith("/delivery/") && identity?.mode !== "DELIVERY"),
    );
  const effectiveOrderMode = checkoutState?.orderMode ?? orderMode;
  const menuPath = getCustomerMenuPath(
    identity ?? {
      mode: effectiveOrderMode,
      source: orderSource,
      tableId,
    },
  );
  const [orderType, setOrderType] = useState<CustomerOrderType>(
    draft?.pending?.payload.orderType ?? effectiveOrderMode,
  );
  const [customerName, setCustomerName] = useState(draft?.pending?.payload.customerName ?? "");
  const [customerPhone, setCustomerPhone] = useState(draft?.pending?.payload.customerPhone ?? "");
  const [deliveryAddress, setDeliveryAddress] = useState(
    draft?.pending?.payload.deliveryAddress ?? "",
  );
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const restoredSession = useRef<string | undefined>(undefined);
  const [quote, setQuote] = useState<{ sessionId?: string; fee: number }>();
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [deliveryValidationVisible, setDeliveryValidationVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutStage, setCheckoutStage] = useState<"review" | "checking-out" | "ordering">(
    "review",
  );
  const selection = useCustomerTableSelection(identity ?? null);
  const submitGuard = useRef(false);
  const mounted = useRef(true);
  const [submissionError, setSubmissionError] = useState("");
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const reviewFingerprint = JSON.stringify({
    draftKey,
    locationKey: location.key,
    checkoutTableMismatch,
    orderType,
    customerName,
    customerPhone,
    deliveryAddress,
    deliveryLocation,
    orderNote: checkoutState?.orderNote,
  });
  const liveReview = useRef(reviewFingerprint);
  useLayoutEffect(() => {
    liveReview.current = reviewFingerprint;
  }, [reviewFingerprint]);
  const orderNote = draft?.pending?.payload.orderNote ?? checkoutState?.orderNote?.trim() ?? "";
  const isDeliveryCheckout = effectiveOrderMode === "DELIVERY";
  const activeDeliverySession = isDeliveryCheckout ? getDeliverySession() : null;
  const sessionId = activeDeliverySession?.id;
  const quotedFee = quote && quote.sessionId === sessionId ? quote.fee : undefined;
  const needsQuote = isDeliveryCheckout && !draft?.pending && quotedFee === undefined;
  const effectiveDeliveryFee = isDeliveryCheckout
    ? draft?.pending
      ? (draft.pending.payload.deliveryFee ?? 0)
      : (quotedFee ?? 0)
    : 0;
  const baseSubtotal = cart.reduce((sum, item) => sum + item.basePrice * item.quantity, 0);
  const addOnModifierSubtotal = cart.reduce(
    (sum, item) => sum + (item.addOnTotal + item.modifierTotal) * item.quantity,
    0,
  );
  const boxFeeSubtotal = cart.reduce(
    (sum, item) =>
      sum +
      (shouldApplyBoxFee(orderType) && item.boxFeeEnabled
        ? Number(item.boxFeeAmount ?? LEGACY_BOX_FEE) * item.quantity
        : 0),
    0,
  );
  const finalTotal = baseSubtotal + addOnModifierSubtotal + boxFeeSubtotal + effectiveDeliveryFee;
  const isDeliveryAddressMissing = isDeliveryCheckout && !deliveryAddress.trim();
  const hasDeliveryValidationErrors = isDeliveryAddressMissing;
  const submitButtonText =
    checkoutStage === "checking-out"
      ? getCustomerText(language, "checkingCart")
      : checkoutStage === "ordering"
        ? getCustomerText(language, "sendingOrder")
        : getCustomerText(language, "placeOrder");

  useEffect(() => {
    if (isDeliveryCheckout && orderType !== "DELIVERY") {
      setOrderType("DELIVERY");
    }
  }, [isDeliveryCheckout, orderType]);

  useEffect(() => {
    if (!isDeliveryCheckout || draft?.pending || restoredSession.current === sessionId) return;
    restoredSession.current = sessionId;
    const savedDetails = getDeliverySessionDetails();
    if (!savedDetails) return;

    setCustomerName(savedDetails.customerName);
    setCustomerPhone(savedDetails.customerPhone);
    setDeliveryAddress(savedDetails.deliveryAddress);
    setDeliveryLocation(savedDetails.deliveryLocation);
  }, [isDeliveryCheckout, sessionId, draft?.pending]);

  useEffect(() => {
    if (!isDeliveryCheckout || draft?.pending) return;
    let active = true;
    setQuote(undefined);
    setQuoteFailed(false);
    getDeliveryFee(sessionId)
      .then((fee) => {
        if (active) setQuote({ sessionId, fee });
      })
      .catch(() => {
        if (active) setQuoteFailed(true);
      });
    return () => {
      active = false;
    };
  }, [isDeliveryCheckout, sessionId, draft?.pending, quoteAttempt]);

  const ensureRequiredModifiers = async (isCurrent: () => boolean) => {
    for (const item of cart) {
      const assignments = await getMenuItemModifiers(item.menuItemId);
      if (!isCurrent()) return false;
      const selectedOptionIds = new Set(item.modifierOptionIds);
      for (const assignment of assignments) {
        const selectedCount = (assignment.modifierGroup?.options ?? []).filter((option) =>
          selectedOptionIds.has(option.id),
        ).length;
        const minSelection = Number(assignment.minSelection ?? 0);
        const maxSelection = Number(assignment.maxSelection ?? 1);

        if (selectedCount < minSelection || selectedCount > maxSelection) {
          toast.error(
            getCustomerText(language, "chooseValidOptionsFor", {
              group: getLocalizedName(assignment.modifierGroup, language),
              item: getLocalizedName(item, language, item.name),
            }),
          );
          const detailPath = getCustomerMenuDetailPath(
            {
              mode: effectiveOrderMode,
              source: orderSource,
              tableId,
            },
            item.menuItemId,
          );
          navigate(detailPath);
          return false;
        }
      }
    }

    return true;
  };

  if (cart.length === 0) {
    return (
      <CustomerShell>
        <CustomerHeader
          title={getCustomerText(language, "checkout")}
          backTo={menuPath}
          showCart={false}
        />
        <CustomerEmptyState
          title={getCustomerText(language, "noItemsToCheckout")}
          description={getCustomerText(language, "cartEmptyCheckout")}
        />
      </CustomerShell>
    );
  }

  const submitOrder = async () => {
    if (needsQuote || submitGuard.current || !draftKey || checkoutTableMismatch) return;
    const existing = store.active()?.pending;
    if (!existing) {
      if (!orderingReady || !selection.ready) {
        setSubmissionError("Wait for the correct table to finish loading.");
        return;
      }
      if (orderType === "DINE_IN" && (!table || table.id !== tableId || !table.isActive)) {
        setSubmissionError("Review the table before ordering.");
        return;
      }
      if (orderType !== "DINE_IN" && !customerName.trim()) {
        toast.error("Please enter your name");
        return;
      }
      if (orderType === "DELIVERY" && !deliveryAddress.trim()) {
        setDeliveryValidationVisible(true);
        return;
      }
    }
    if (!store.acquire(draftKey)) {
      setSubmissionError("A request for this draft is still resolving. Keep this page open.");
      return;
    }
    submitGuard.current = true;
    setSubmitting(true);
    setSubmissionError("");
    const sourceKey = draftKey;
    const sourceReview = liveReview.current;
    const wasRetry = Boolean(existing);
    let request: PendingCustomerOrder | undefined = existing;
    let sent = false;
    try {
      if (!request) {
        const snapshot = store.snapshot();
        const fingerprint = liveReview.current;
        setCheckoutStage("checking-out");
        const canSubmit = await ensureRequiredModifiers(
          () => mounted.current && store.matches(snapshot) && liveReview.current === fingerprint,
        );
        if (!mounted.current || !store.matches(snapshot) || liveReview.current !== fingerprint)
          throw Error(
            "The table, cart, or order details changed. Review the order before submitting.",
          );
        if (!canSubmit) return;
        const deliverySession = orderType === "DELIVERY" ? activeDeliverySession : null;
        request = store.freeze(snapshot, {
          orderType,
          tableId: orderType === "DELIVERY" ? null : snapshot.identity.tableId,
          tableNumber: orderType === "DINE_IN" ? snapshot.table!.name : null,
          customerName: orderType !== "DINE_IN" ? customerName.trim() : null,
          customerPhone: orderType === "DELIVERY" ? customerPhone.trim() : null,
          orderNote: orderNote || null,
          deliveryAddress:
            orderType === "DELIVERY"
              ? [
                  deliveryAddress.trim(),
                  customerPhone.trim() ? `Phone: ${customerPhone.trim()}` : null,
                  deliveryLocation.trim() ? `Location: ${deliveryLocation.trim()}` : null,
                ]
                  .filter(Boolean)
                  .join("\n")
              : null,
          deliverySessionId: deliverySession?.id ?? null,
          deliverySessionCode: deliverySession?.code ?? null,
          deliveryFee: orderType === "DELIVERY" ? effectiveDeliveryFee : 0,
          items: snapshot.items.map((item) => ({
            menuItemId: item.menuItemId,
            quantity: item.quantity,
            addOnIds: item.addOnIds,
            modifierOptionIds: item.modifierOptionIds,
            customerNote: item.note?.trim() || undefined,
          })),
        });
      }
      setCheckoutStage("ordering");
      sent = true;
      const order = await createOrder(request.payload, request.key);
      if (request.payload.orderType === "DINE_IN" && order.tableId !== request.payload.tableId)
        throw Error(
          "The returned order has a different table. Ask staff to reconcile this request before ordering again.",
        );
      const resolved = store.complete(sourceKey, request.key);
      const stillHere =
        resolved &&
        mounted.current &&
        store.getState().activeKey === sourceKey &&
        liveReview.current === sourceReview;
      const historyIdentity = {
        mode: request.payload.orderType,
        tableId:
          request.payload.orderType === "TAKEAWAY" ? identity?.tableId : request.payload.tableId,
        tableName:
          request.payload.orderType === "TAKEAWAY"
            ? store.getState().drafts[sourceKey]?.label
            : request.payload.tableNumber,
        deliverySessionId: request.payload.deliverySessionId,
        source: identity?.source ?? ("TABLE" as const),
      };
      if (stillHere) rememberCustomerSessionOrder(historyIdentity, order);
      else rememberSubmittedOrder(order);
      if (request.payload.orderType === "DELIVERY" && activeDeliverySession)
        rememberDeliverySessionOrder(activeDeliverySession, {
          customerName,
          customerPhone,
          deliveryAddress,
          deliveryLocation,
        });
      if (stillHere) {
        const completedTableId =
          request.payload.orderType === "DINE_IN" ? request.payload.tableId : null;
        navigate(
          `/customer/order/success/${order.id}${completedTableId ? `?tableId=${completedTableId}` : ""}`,
          { replace: true, state: { order, tableId: completedTableId } },
        );
      }
    } catch (error) {
      const response = axios.isAxiosError(error) ? error.response : undefined;
      const data = response?.data as
        | StockConflictResponse
        | { code: "DELIVERY_FEE_CHANGED" | "ORDERING_CHANGED" | "CATALOG_CHANGED" }
        | undefined;
      const definitiveRejection =
        !wasRetry &&
        sent &&
        request &&
        ([400, 422].includes(response?.status ?? 0) ||
          data?.code === "STOCK_CONFLICT" ||
          data?.code === "DELIVERY_FEE_CHANGED" ||
          data?.code === "ORDERING_CHANGED" ||
          data?.code === "CATALOG_CHANGED");
      if (definitiveRejection && request) {
        try {
          const rejected = store.rejectPending(sourceKey, request.key);
          if (
            rejected &&
            mounted.current &&
            sourceKey === store.getState().activeKey &&
            data?.code === "DELIVERY_FEE_CHANGED"
          ) {
            setQuote(undefined);
            setQuoteAttempt((value) => value + 1);
          }
          if (
            rejected &&
            sourceKey === store.getState().activeKey &&
            data?.code === "STOCK_CONFLICT" &&
            data.stockConflicts?.length
          )
            applyStockConflicts(data.stockConflicts);
        } catch (storageError) {
          if (mounted.current)
            setSubmissionError(
              getErrorMessage(
                storageError,
                "Keep the retained request and ask staff to reconcile it.",
              ),
            );
          return;
        }
      }
      const message = getErrorMessage(
        error,
        "The response is uncertain. Retry the retained request; do not start a replacement order.",
      );
      if (mounted.current) {
        setSubmissionError(message);
        toast.error(message);
      }
    } finally {
      store.release(sourceKey);
      submitGuard.current = false;
      if (mounted.current) {
        setSubmitting(false);
        setCheckoutStage("review");
      }
    }
  };

  return (
    <CustomerShell bottomPadding={false}>
      <CustomerHeader
        title={getCustomerText(language, "checkout")}
        backTo={menuPath}
        showCart={false}
      />
      <main className="space-y-6 px-4 py-5 pb-32">
        <p role="status" className="rounded-xl border border-border p-4 font-semibold">
          {draft?.pending
            ? `Retained request for ${draft.pending.payload.tableNumber ?? draft.pending.payload.orderType}`
            : selection.ready
              ? `Ordering for ${orderType === "DINE_IN" ? table?.name : orderType}`
              : "Validating table…"}
        </p>
        {draft?.pending && (
          <div className="rounded-xl border border-border p-4 text-sm">
            <p>
              This request may already be accepted. Retry sends the same table, items, details, and
              key. Editing is locked until it resolves.
            </p>
            <p className="break-all">Reference: {draft.pending.key}</p>
            {draft.pending.payload.customerName && <p>{draft.pending.payload.customerName}</p>}
            {draft.pending.payload.deliveryAddress && (
              <p>{draft.pending.payload.deliveryAddress}</p>
            )}
          </div>
        )}
        {checkoutTableMismatch && (
          <p role="alert" className="text-destructive">
            The checkout link does not match this draft's table. Return to the cart or scan the
            intended table QR.
          </p>
        )}
        {(submissionError || selection.error) && (
          <p role="alert" className="text-destructive">
            {submissionError || selection.error}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Read our{" "}
          <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" className="underline">
            Privacy Policy draft
          </a>{" "}
          for details about personal information used for orders.
        </p>
        <fieldset disabled={submitting || Boolean(draft?.pending)} className="contents">
          {!isDeliveryCheckout && (
            <section>
              <h2 className="mb-3 text-base font-semibold">
                {getCustomerText(language, "orderType")}
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setOrderType("DINE_IN")}
                  disabled={!tableId}
                  className={`rounded-xl border px-4 py-3 ${
                    orderType === "DINE_IN"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card disabled:cursor-not-allowed disabled:opacity-40"
                  }`}
                >
                  {getCustomerText(language, "dineIn")}
                </button>
                <button
                  type="button"
                  onClick={() => setOrderType("TAKEAWAY")}
                  className={`rounded-xl border px-4 py-3 ${
                    orderType === "TAKEAWAY"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card"
                  }`}
                >
                  {getCustomerText(language, "takeaway")}
                </button>
              </div>
            </section>
          )}

          {orderType === "DINE_IN" && (
            <section className="rounded-xl border border-border bg-card p-4">
              <p className="text-sm text-muted-foreground">Table</p>
              <p className="mt-1 text-lg font-semibold">{table?.name ?? "Table selected"}</p>
            </section>
          )}

          {orderType === "TAKEAWAY" && (
            <section>
              <label className="text-base font-semibold">Your Name</label>
              <input
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder="Enter your name in English"
                className="mt-2 w-full rounded-xl border border-border bg-input-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </section>
          )}

          {orderType === "DELIVERY" && (
            <section className="space-y-4">
              <h2 className="text-base font-semibold">Delivery Details</h2>
              <div>
                <label className="text-base font-semibold">Your Name</label>
                <input
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  placeholder="Enter your Acc name"
                  className="mt-2 w-full rounded-xl border border-border bg-input-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label className="text-base font-semibold">Phone Number</label>
                <input
                  value={customerPhone}
                  onChange={(event) => setCustomerPhone(event.target.value)}
                  type="tel"
                  placeholder="Enter your phone number (optional)"
                  inputMode="tel"
                  className="mt-2 w-full rounded-xl border border-border bg-input-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <p className="mt-2 text-sm text-muted-foreground">Optional</p>
              </div>
              <div>
                <label className="text-base font-semibold">Delivery Address</label>
                <textarea
                  value={deliveryAddress}
                  onChange={(event) => setDeliveryAddress(event.target.value)}
                  placeholder="House number, street, ward, township..."
                  rows={3}
                  required
                  aria-invalid={deliveryValidationVisible && isDeliveryAddressMissing}
                  className="mt-2 w-full resize-none rounded-xl border border-border bg-input-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
                />
                {deliveryValidationVisible && isDeliveryAddressMissing && (
                  <p className="mt-2 text-sm text-destructive">Delivery address is required.</p>
                )}
              </div>
              <div>
                <label className="text-base font-semibold">Location Link or Note</label>
                <input
                  value={deliveryLocation}
                  onChange={(event) => setDeliveryLocation(event.target.value)}
                  placeholder="Google Maps link, landmark, or extra direction"
                  className="mt-2 w-full rounded-xl border border-border bg-input-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </section>
          )}

          <section className="rounded-xl border border-border bg-card p-4">
            <h2 className="text-base font-semibold">Items</h2>
            <div className="mt-3 space-y-3">
              {cart.map((item) => (
                <div key={item.cartId} className="flex justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">
                    {item.quantity}x {item.name}
                  </span>
                  <span>{formatCurrency(item.unitPrice * item.quantity)}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 space-y-2 border-t border-border pt-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Items</span>
                <span>{formatCurrency(baseSubtotal + boxFeeSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Extras</span>
                <span>{formatCurrency(addOnModifierSubtotal)}</span>
              </div>
              {isDeliveryCheckout && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Delivery fee</span>
                  <span>{needsQuote ? "—" : formatCurrency(effectiveDeliveryFee)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-2 font-semibold">
                <span>Total</span>
                <span className="text-primary">
                  {needsQuote ? "—" : formatCurrency(finalTotal)}
                </span>
              </div>
            </div>
            {orderNote && (
              <div className="mt-4 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Order note
                </span>
                <p className="mt-1 leading-6 text-foreground">{orderNote}</p>
              </div>
            )}
          </section>
        </fieldset>
        <section className="flex items-start gap-3 rounded-xl bg-success/10 p-4 text-sm text-success">
          <CheckCircle2 className="mt-0.5 h-5 w-5" />
          <p>Your order will be sent directly to the shop after confirmation.</p>
        </section>
      </main>

      {needsQuote ? (
        <div
          role="status"
          className="customer-fixed-footer fixed bottom-0 left-1/2 z-40 w-full max-w-2xl -translate-x-1/2 border-t border-border bg-card p-4 text-center shadow-lg"
        >
          {quoteFailed ? (
            <>
              Unable to check the delivery fee.{" "}
              <button
                type="button"
                className="font-semibold text-primary underline"
                onClick={() => setQuoteAttempt((value) => value + 1)}
              >
                Try again
              </button>
            </>
          ) : (
            "Checking delivery fee…"
          )}
        </div>
      ) : (
        <StickyCheckoutFooter
          total={finalTotal}
          buttonText={
            submitting ? submitButtonText : draft?.pending ? "Retry retained order" : "Place Order"
          }
          disabled={submitting || checkoutTableMismatch || (!draft?.pending && !selection.ready)}
          loading={submitting}
          onClick={() => {
            if (!draft?.pending && hasDeliveryValidationErrors) {
              setDeliveryValidationVisible(true);
              toast.error("Please complete the required delivery details");
              return;
            }
            void submitOrder();
          }}
        />
      )}
    </CustomerShell>
  );
}
