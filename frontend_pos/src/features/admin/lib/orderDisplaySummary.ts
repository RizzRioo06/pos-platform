import type { Order } from "../../../types/domain";

export const formatOrderPaymentMethod = (method?: string | null) => {
  if (method === "SPLIT") return "Split payment";
  if (method === "CARD") return "Card";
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
  const due = sumOrders(payableOrders);
  const grouped = payableOrders.some(
    (order) =>
      (order.orderType === "DINE_IN" && order.tableId) ||
      (order.orderType === "DELIVERY" && order.deliverySessionId),
  );
  // A share can settle orders outside the selected day. Only the full bill
  // can subtract those tenders from the correct group total.
  const openTotal = due.total;
  const collected = payableOrders
    .flatMap((o) => (o.splitBillId ? (o.splitTenders ?? []) : []))
    .reduce((sum, t) => sum + Math.round(Number(t.amount) * 100), 0);
  if (collected) due.total = (Math.round(due.total * 100) - collected) / 100;
  return {
    due,
    history: {
      grouped,
      label: grouped ? "Open orders on this day" : payableOrders.length ? "Amount due" : "Total",
      amount: grouped ? openTotal : due.total,
    },
    paid: sumOrders(paid),
    showAmountDue: paid.length === 0 || payableOrders.length > 0,
    paymentMethod: paymentMethods.length > 1 ? "See order methods" : paymentMethods[0],
  };
};
