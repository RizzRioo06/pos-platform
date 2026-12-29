import { StripeCustomerPayment } from "../components/StripeCustomerPayment";
import { useOrderingShop } from "../usePublicShop";
import { CheckCircle2, Home, ReceiptText } from "lucide-react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { Order } from "../../../types/domain";
import { formatCurrency } from "../../../utils/format";
import { CustomerEmptyState } from "../components/CustomerEmptyState";
import { CustomerShell } from "../components/CustomerShell";
import { useCustomerCart } from "../CustomerCartContext";
import { useEffect, useState } from "react";
import {
  CUSTOMER_SESSION_ORDERS_UPDATED_EVENT,
  findCustomerSessionOrder,
  getCustomerMenuPath,
} from "../customerSessionOrders";

export function CustomerOrderSuccessPage() {
  const shop = useOrderingShop();
  const navigate = useNavigate();
  const { id: orderId } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { orderMode, orderSource, tableId: contextTableId, identity } = useCustomerCart();
  const state = location.state as { order?: Order; tableId?: string | null } | null;
  const [latest, setLatest] = useState(() => (orderId ? findCustomerSessionOrder(orderId) : null));
  useEffect(() => {
    const refresh = () => setLatest(orderId ? findCustomerSessionOrder(orderId) : null);
    window.addEventListener(CUSTOMER_SESSION_ORDERS_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(CUSTOMER_SESSION_ORDERS_UPDATED_EVENT, refresh);
  }, [orderId]);
  const order = latest && latest.id === orderId ? latest : state?.order;
  const tableId = contextTableId ?? state?.tableId ?? searchParams.get("tableId");
  const menuPath = getCustomerMenuPath(
    identity ?? {
      mode: orderMode,
      source: orderSource,
      tableId,
    },
  );

  if (!order) {
    return (
      <CustomerShell>
        <CustomerEmptyState
          icon={ReceiptText}
          title="Order details unavailable"
          description="Your order was submitted, but this confirmation page was refreshed."
          action={
            <button
              type="button"
              onClick={() => navigate(menuPath)}
              className="rounded-xl bg-primary px-5 py-3 text-primary-foreground"
            >
              Back to Menu
            </button>
          }
        />
      </CustomerShell>
    );
  }

  const orderCode = order.code ?? order.orderNumber ?? order.id.slice(0, 8);
  const total = Number(order.grandTotal ?? order.totalAmount ?? 0);
  const orderNote = order.orderNote?.trim();

  return (
    <CustomerShell bottomPadding={false}>
      <main className="flex min-h-screen flex-col items-center justify-center px-5 py-10 text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-full bg-success/10 text-success">
          <CheckCircle2 className="h-11 w-11" />
        </div>
        <h1 className="mt-5 text-2xl font-semibold">Order Placed</h1>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          Your order has been sent to {shop.name}. Please keep this screen for reference.
        </p>

        <div className="mt-6 w-full rounded-xl border border-border bg-card p-5 text-left">
          <div className="flex justify-between gap-3">
            <span className="text-sm text-muted-foreground">Order</span>
            <span className="font-semibold">{orderCode}</span>
          </div>
          <div className="mt-3 flex justify-between gap-3">
            <span className="text-sm text-muted-foreground">Status</span>
            <span className="font-semibold">{order.status ?? "OPEN"}</span>
          </div>
          <div className="mt-3 flex justify-between gap-3">
            <span className="text-sm text-muted-foreground">Total</span>
            <span className="font-semibold text-primary">{formatCurrency(total)}</span>
          </div>
          {Number(order.discountAmount) > 0 && (
            <p className="mt-2 text-sm">
              Discount included · {formatCurrency(-Number(order.discountAmount))}
            </p>
          )}
          {orderNote && (
            <div className="mt-3 border-t border-dashed border-border pt-3">
              <span className="text-sm text-muted-foreground">Order note</span>
              <p className="mt-1 text-sm font-medium leading-6 text-foreground">{orderNote}</p>
            </div>
          )}
        </div>

        <StripeCustomerPayment
          key={order.id + "/" + order.grandTotal + "/" + order.discountAmount + "/" + order.updatedAt}
          id={order.id}
          confirmation
        />
        <div className="mt-6 grid w-full gap-3">
          <button
            type="button"
            onClick={() => navigate("/customer/orders")}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-primary px-5 py-3 text-primary"
          >
            <ReceiptText className="h-5 w-5" />
            View Orders
          </button>
          <button
            type="button"
            onClick={() => navigate(menuPath)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-primary-foreground"
          >
            <Home className="h-5 w-5" />
            Back to Menu
          </button>
        </div>
      </main>
    </CustomerShell>
  );
}
