import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  confirmOrderGroupPayment,
  getOrderGroupPaymentReview,
  paymentReviewIsStale,
  type OrderGroupPaymentResult,
  type OrderGroupPaymentReview,
} from "../../../api/paymentApi";
import { PaymentMethodDialog } from "../../../shared/ui/PaymentMethodDialog";
import type { Order } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";

interface Props {
  anchorOrderId: string;
  title: string;
  onClose: () => void;
  onPaid: (
    payment: OrderGroupPaymentResult,
    reviewedOrders: Order[],
    shouldPrintReceipt: boolean,
  ) => Promise<void>;
}

export function OrderGroupPaymentDialog({ anchorOrderId, title, onClose, onPaid }: Props) {
  const [review, setReview] = useState<OrderGroupPaymentReview | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [reviewChanged, setReviewChanged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const confirming = useRef(false);

  const loadReview = useCallback(
    async (signal?: AbortSignal) => {
      setReview(null);
      setRefreshing(true);
      setRefreshFailed(false);
      try {
        const next = await getOrderGroupPaymentReview(anchorOrderId, signal);
        if (!signal?.aborted) setReview(next);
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

  const confirm = async (
    paymentMethod: "CASH" | "PROMPTPAY",
    receivedAmount?: number,
    shouldPrintReceipt = true,
  ) => {
    if (!review?.orders.length || refreshing || confirming.current) return;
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
        toast.error("Payment was recorded. The receipt could not be queued.");
      }
      onClose();
    } catch (error) {
      if (paymentReviewIsStale(error)) {
        setReviewChanged(true);
        await loadReview();
      } else {
        toast.error(getErrorMessage(error, "Unable to confirm payment"));
      }
    } finally {
      confirming.current = false;
      setSubmitting(false);
    }
  };

  const notice = refreshing
    ? "Loading all unpaid orders…"
    : refreshFailed
      ? "Could not refresh unpaid orders. Try again to review the current total."
      : !review?.orders.length
        ? "No open unpaid orders remain in this group."
        : reviewChanged
          ? "The bill changed. Review the updated orders and total before confirming again."
          : undefined;

  return (
    <PaymentMethodDialog
      title={title}
      review={review}
      notice={notice}
      loading={refreshing || submitting}
      onRetry={refreshFailed ? () => void loadReview() : undefined}
      onCancel={onClose}
      onConfirm={confirm}
    />
  );
}
