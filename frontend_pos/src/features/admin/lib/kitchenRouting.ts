import type { Order } from "../../../types/domain";

// New orders carry the dispatch decision from the transaction. Older orders
// predate the switch and used the item flag alone.
export function hasKitchenWork(order: Order) {
  return (
    order.automaticKitchen !== false &&
    order.status !== "CANCELLED" &&
    Boolean(
      order.items?.some(
        (item) =>
          item.sendToKitchen !== false &&
          item.status !== "CANCELLED" &&
          (item.menuItemId || item.manualPrintToKitchen),
      ),
    )
  );
}
