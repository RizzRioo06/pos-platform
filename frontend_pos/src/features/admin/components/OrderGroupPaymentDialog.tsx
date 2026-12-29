import { useCallback, useEffect, useRef, useState } from "react";
import { SplitPaymentEditor } from "./SplitPaymentEditor";
import { DiscountEditor } from "./DiscountEditor";
import { useAuthStore } from "../../../stores/authStore";
import toast from "react-hot-toast";
import {
  confirmOrderGroupPayment,
  getOrderGroupPaymentReview,
  getPayment,
  paymentReviewIsStale,
  type OrderGroupPaymentResult,
  type OrderGroupPaymentReview,
} from "../../../api/paymentApi";
import { PaymentMethodDialog } from "../../../shared/ui/PaymentMethodDialog";
import type { Order } from "../../../types/domain";
import { getErrorMessage, isUncertainWrite } from "../../../utils/errors";

interface Props {
  anchorOrderId: string;
  title: string;
  onClose: () => void;
  onReconcile?: () => void;
  onPaid: (
    payment: OrderGroupPaymentResult,
    reviewedOrders: Order[],
    shouldPrintReceipt: boolean,
  ) => Promise<void>;
}

export function OrderGroupPaymentDialog({
  anchorOrderId,
  title,
  onClose,
  onPaid,
  onReconcile,
}: Props) {
  const [review, setReview] = useState<OrderGroupPaymentReview | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [reviewChanged, setReviewChanged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const admin = useAuthStore((state) => state.user?.role === "ADMIN");
  const [splitting, setSplitting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const confirming = useRef(false);
  const [uncertain, setUncertain] = useState(false);
  const [paidOrder, setPaidOrder] = useState("");
  const closeReview = () => {
    if (uncertain || reviewChanged || review?.split || !review?.orders.length) onReconcile?.();
    onClose();
  };

  const loadReview = useCallback(
    async (signal?: AbortSignal, verify = false) => {
      setPaidOrder("");
      setReview(null);
      setRefreshing(true);
      setRefreshFailed(false);
      try {
        const next = await getOrderGroupPaymentReview(anchorOrderId, signal);
        if (signal?.aborted) return;
        // Older servers can follow a reused table into the next seating.
        if (!next.orders.some((order) => order.id === anchorOrderId)) {
          if (verify) {
            const payment = await getPayment(anchorOrderId, signal);
            if (signal?.aborted) return;
            if (payment.id !== anchorOrderId) throw new Error("Payment reference changed");
            if (payment.paymentStatus === "PAID" || payment.paymentStatus === "CONFIRMED")
              setPaidOrder(payment.orderNumber || anchorOrderId);
          }
          setReview({ orders: [], totalAmount: 0 });
        } else setReview(next);
      } catch {
        if (!signal?.aborted) setRefreshFailed(true);
      } finally {
        if (!signal?.aborted) setRefreshing(false);
      }
    },
    [anchorOrderId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadReview(controller.signal);
    return () => controller.abort();
  }, [loadReview]);

  const checkout = review?.orders.find((order) =>
    order.stripePayments?.some((p) => p.activeOrderId),
  );
  const confirm = async (
    paymentMethod: "CASH" | "PROMPTPAY",
    receivedAmount?: number,
    shouldPrintReceipt = true,
  ) => {
    if (
      splitting ||
      review?.split ||
      editing ||
      !review?.orders.length ||
      checkout ||
      refreshing ||
      confirming.current
    )
      return;
    confirming.current = true;
    setSubmitting(true);
    try {
      const payment = await confirmOrderGroupPayment(
        review.orders.map((order) => order.id),
        {
          paymentMethod,
          receivedAmount,
          expectedTotal: review.totalAmount,
        },
      );
      try {
        await onPaid(payment, review.orders, shouldPrintReceipt);
      } catch {
        toast.error("Payment was recorded. Check Receipts in paid orders before printing again.");
      }
      onClose();
    } catch (error) {
      if (paymentReviewIsStale(error)) {
        setReviewChanged(true);
        await loadReview();
      } else if (isUncertainWrite(error)) {
        setUncertain(true);
        await loadReview(undefined, true);
      } else {
        toast.error(getErrorMessage(error, "Unable to confirm payment"));
      }
    } finally {
      confirming.current = false;
      setSubmitting(false);
    }
  };

  function reviewNotice() {
    if (checkout)
      return `Online checkout is active for ${checkout.orderNumber || "this order"}. Do not collect this bill. Ask the customer to finish or cancel checkout, then refresh.`;
    if (uncertain) {
      if (refreshing) return "Checking the payment record. Do not collect again.";
      if (refreshFailed)
        return "Payment status unknown. Do not collect or print again. Refresh to check the bill.";
      if (paidOrder)
        return (
          paidOrder +
          " is marked paid. Do not collect again. Check Receipts in paid orders before printing."
        );
      if (!review?.orders.length)
        return "The original bill is closed. Check order history before collecting or printing.";
      return "The response was lost. Check the updated balance and recorded shares before collecting or returning money.";
    }
    if (refreshing) return "Loading all unpaid orders…";
    if (refreshFailed)
      return "Could not refresh unpaid orders. Try again to review the current total.";
    if (!review?.orders.length)
      return "This order is no longer open for payment. Refresh orders to check the current bill.";
    if (reviewChanged)
      return "The bill changed. Review the updated orders and total before confirming again.";
  }

  return (
    <PaymentMethodDialog
      title={title}
      review={checkout ? null : review}
      notice={reviewNotice()}
      loading={refreshing || submitting || adjusting}
      onSplit={
        !checkout && review?.discountVersion && !review.split ? () => setSplitting(true) : undefined
      }
      onEditDiscount={
        admin && review?.discountVersion && !checkout && !review.split
          ? () => setEditing(true)
          : undefined
      }
      editor={
        (splitting || review?.split) && review?.discountVersion && !checkout ? (
          <SplitPaymentEditor
            key={review.split?.tenders.at(-1)?.id ?? "start"}
            review={review}
            version={review.discountVersion}
            admin={admin}
            onBusy={setAdjusting}
            onBack={() => setSplitting(false)}
            onRefresh={(unknownOutcome = false) => {
              setSplitting(false);
              setUncertain(unknownOutcome);
              void loadReview(undefined, unknownOutcome);
            }}
            onReview={(next) => {
              setSplitting(false);
              setUncertain(false);
              setReviewChanged(false);
              setReview(next);
            }}
            onPaid={async (payment, print) => {
              try {
                await onPaid(payment, review.orders, print);
              } catch {
                toast.error("Payment recorded. Check receipt history before reprinting.");
              }
              onClose();
            }}
          />
        ) : editing && admin && review?.discountVersion && !checkout ? (
          <DiscountEditor
            review={review}
            version={review.discountVersion}
            onBusy={setAdjusting}
            onBack={() => setEditing(false)}
            onSaved={(next) => {
              setEditing(false);
              setReviewChanged(false);
              setReview(next);
            }}
            onRefresh={() => {
              setEditing(false);
              setReviewChanged(true);
              void loadReview();
            }}
          />
        ) : null
      }
      onRetry={refreshFailed || checkout ? () => void loadReview(undefined, uncertain) : undefined}
      onCancel={closeReview}
      onConfirm={confirm}
    />
  );
}
