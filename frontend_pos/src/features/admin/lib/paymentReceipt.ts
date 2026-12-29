import type { Order } from "../../../types/domain";
import { createPrintJob } from "../../../api/printJobApi";
import { getPrinterSettings } from "../../../utils/printerSettings";

type ReceiptReference = Pick<Order, "id" | "paymentId">;

export const paymentGroupKey = (order: ReceiptReference) =>
  order.paymentId ? `payment:${order.paymentId}` : `legacy:${order.id}`;

export async function queuePaymentReceipt(orders: ReceiptReference[], isReprint = false) {
  const anchor = orders[0];
  if (!anchor || orders.some((order) => paymentGroupKey(order) !== paymentGroupKey(anchor)))
    throw new Error("Select one payment to print.");
  const { paperSize, receiptLanguage } = getPrinterSettings();
  // The server supplies the full bill, tender and shop profile from this anchor.
  return createPrintJob({
    orderId: anchor.id,
    printType: "RECEIPT",
    payload: {
      paymentId: anchor.paymentId,
      isReprint,
      paperSize,
      receiptLanguage,
      queuedAt: new Date().toISOString(),
    },
    idempotencyKey: isReprint ? undefined : `receipt:${paymentGroupKey(anchor)}:v2`,
  });
}
