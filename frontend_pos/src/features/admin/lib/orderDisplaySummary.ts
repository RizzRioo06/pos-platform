import type { Order } from "../../../types/domain";

export const formatOrderPaymentMethod = (method?: string | null) => {
  if (method === "CASH") return "Cash";
  if (method === "PROMPTPAY") return "QR / PromptPay";
  return "Method not recorded";
};

const sumOrders = (orders: Order[]) =>
  orders.reduce(
    (totals, order) => {
      totals.total += Number(order.grandTotal ?? order.totalAmount ?? 0);
      totals.subtotal += Number(order.subtotal ?? 0);
      totals.deliveryFee += Number(order.deliveryFee ?? 0);
      totals.itemCount += (order.items ?? []).filter((item) => item.status !== "CANCELLED").length;
      return totals;
    },
    { total: 0, subtotal: 0, deliveryFee: 0, itemCount: 0 },
  );

export const getOrderDisplaySummary = (payableOrders: Order[], paidOrders: Order[]) => {
  const paid = paidOrders.filter((order) => order.status !== "CANCELLED");
  const paymentMethods = [
    ...new Set(paid.map((order) => formatOrderPaymentMethod(order.paymentMethod))),
  ];
  return {
    due: sumOrders(payableOrders),
    paid: sumOrders(paid),
    showAmountDue: paid.length === 0 || payableOrders.length > 0,
    paymentMethod: paymentMethods.length > 1 ? "See order methods" : paymentMethods[0],
  };
};
