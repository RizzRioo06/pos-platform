import { LEGACY_BOX_FEE } from "../../../shared/legacyBoxFee";
import { CustomerDraftReview } from "../components/CustomerDraftReview";
import { ShoppingBag, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { formatCurrency } from "../../../utils/format";
import { useLanguage } from "../../../contexts/LanguageContext";
import { useCustomerCart } from "../CustomerCartContext";
import { CustomerEmptyState } from "../components/CustomerEmptyState";
import { CustomerHeader } from "../components/CustomerHeader";
import { CustomerShell } from "../components/CustomerShell";
import { QuantitySelector } from "../components/QuantitySelector";
import { StickyCheckoutFooter } from "../components/StickyCheckoutFooter";
import { getCustomerText } from "../customerI18n";
import { getLocalizedName, shouldApplyBoxFee } from "../customerTypes";
import { getCustomerMenuPath } from "../customerSessionOrders";

export function CustomerCartPage() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const {
    cart,
    cartTotal,
    removeFromCart,
    updateQuantity,
    orderMode,
    orderSource,
    tableId,
    orderingReady,
    cartLocked,
    draft,
    draftKey,
    identity,
  } = useCustomerCart();
  const [orderNote, setOrderNote] = useState("");
  const menuPath = getCustomerMenuPath({
    mode: orderMode,
    source: orderSource,
    tableId: identity?.tableId ?? tableId,
  });

  const baseSubtotal = cart.reduce((sum, item) => sum + item.basePrice * item.quantity, 0);
  const addOnModifierSubtotal = cart.reduce(
    (sum, item) => sum + (item.addOnTotal + item.modifierTotal) * item.quantity,
    0,
  );
  const boxFeeSubtotal = cart.reduce(
    (sum, item) =>
      sum +
      (shouldApplyBoxFee(orderMode) && item.boxFeeEnabled
        ? Number(item.boxFeeAmount ?? LEGACY_BOX_FEE) * item.quantity
        : 0),
    0,
  );

  if (cart.length === 0) {
    return (
      <CustomerShell>
        <CustomerHeader
          title={getCustomerText(language, "shoppingCart")}
          backTo={menuPath}
          showCart={false}
        />
        <CustomerDraftReview />
        <CustomerEmptyState
          icon={ShoppingBag}
          title={getCustomerText(language, "yourCartIsEmpty")}
          description={getCustomerText(language, "addFavoritesToStart")}
          action={
            <button
              type="button"
              onClick={() => navigate(menuPath)}
              className="rounded-xl bg-primary px-6 py-3 text-primary-foreground"
            >
              {getCustomerText(language, "browseMenu")}
            </button>
          }
        />
      </CustomerShell>
    );
  }

  return (
    <CustomerShell bottomPadding={false}>
      <CustomerHeader
        title={getCustomerText(language, "shoppingCart")}
        backTo={menuPath}
        showCart={false}
      />
      <CustomerDraftReview />
      <main className="space-y-6 px-4 py-5 pb-32">
        <section className="space-y-3">
          {cart.map((item) => {
            const stockLimit =
              item.hasStockTracking && item.stock != null ? Number(item.stock) : undefined;

            return (
              <article key={item.cartId} className="rounded-xl border border-border bg-card p-4">
                <div className="flex gap-3">
                  <div className="h-20 w-20 overflow-hidden rounded-lg bg-muted">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="line-clamp-1 text-base font-medium">
                          {getLocalizedName(item, language, item.name)}
                        </h2>
                        {item.note && (
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                            {getCustomerText(language, "note")}: {item.note}
                          </p>
                        )}
                        {(item.addOns.length > 0 || item.modifierOptions.length > 0) && (
                          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                            {item.modifierOptions.length > 0 && (
                              <p>
                                {getCustomerText(language, "options")}:{" "}
                                {item.modifierOptions
                                  .map((option) => getLocalizedName(option, language))
                                  .join(", ")}
                              </p>
                            )}
                            {item.addOns.length > 0 && (
                              <p>
                                {getCustomerText(language, "addOns")}:{" "}
                                {item.addOns
                                  .map((addOn) => getLocalizedName(addOn, language))
                                  .join(", ")}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={cartLocked}
                        onClick={() => removeFromCart(item.cartId)}
                        className="rounded-lg p-1 text-destructive hover:bg-destructive/10"
                        aria-label={`${getCustomerText(language, "remove")} ${item.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <p className="font-semibold text-primary">{formatCurrency(item.unitPrice)}</p>
                      {stockLimit != null && (
                        <p className="text-xs text-muted-foreground">
                          {getCustomerText(language, "leftInStock", { count: stockLimit })}
                        </p>
                      )}
                      <QuantitySelector
                        disabled={cartLocked}
                        size="sm"
                        value={item.quantity}
                        max={stockLimit}
                        onChange={(next) => {
                          if (stockLimit != null && next > stockLimit) {
                            toast.error(
                              getCustomerText(language, "onlyLeftInStock", {
                                count: stockLimit,
                              }),
                            );
                            return;
                          }
                          updateQuantity(item.cartId, next);
                        }}
                      />
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </section>

        <section>
          <label className="text-base font-semibold">
            {getCustomerText(language, "orderNote")}
          </label>
          <textarea
            disabled={cartLocked}
            value={orderNote}
            onChange={(event) => setOrderNote(event.target.value)}
            placeholder={getCustomerText(language, "orderNotePlaceholder")}
            rows={3}
            className="mt-2 w-full resize-none rounded-xl border border-border bg-input-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </section>

        <section className="rounded-xl bg-secondary/50 p-4">
          <h2 className="text-base font-semibold">{getCustomerText(language, "orderSummary")}</h2>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Items</span>
              <span>{formatCurrency(baseSubtotal + boxFeeSubtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{getCustomerText(language, "extras")}</span>
              <span>{formatCurrency(addOnModifierSubtotal)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
              <span>{getCustomerText(language, "total")}</span>
              <span className="text-primary">{formatCurrency(cartTotal)}</span>
            </div>
          </div>
        </section>
      </main>

      <StickyCheckoutFooter
        disabled={!orderingReady && !draft?.pending}
        total={cartTotal}
        buttonText={getCustomerText(language, "proceedToCheckout")}
        onClick={() =>
          navigate(
            `${orderMode === "DELIVERY" ? "/delivery/checkout" : "/customer/checkout"}${identity?.tableId ? `?tableId=${encodeURIComponent(identity.tableId)}` : ""}`,
            {
              state: { orderMode, orderNote, draftKey },
            },
          )
        }
      />
    </CustomerShell>
  );
}
