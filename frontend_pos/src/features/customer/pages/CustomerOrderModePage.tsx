import { useOrderingShop } from "../usePublicShop";
import { CheckCircle2, ShoppingBag, UtensilsCrossed } from "lucide-react";
import { useMemo } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useCustomerTableSelection } from "../useCustomerTableSelection";
import { activateCustomerOrderSession } from "../customerSessionOrders";
import { CustomerShell } from "../components/CustomerShell";
import { CustomerHeader } from "../components/CustomerHeader";
import { CustomerEmptyState } from "../components/CustomerEmptyState";
import { useLanguage } from "../../../contexts/LanguageContext";
import { getCustomerText } from "../customerI18n";

export function CustomerOrderModePage() {
  const shop = useOrderingShop();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const tableId = searchParams.get("tableId");
  const isDeliveryLanding = location.pathname.startsWith("/delivery");
  const { language } = useLanguage();
  const selection = useCustomerTableSelection(
    tableId ? { mode: "DINE_IN", source: "TABLE", tableId } : null,
  );
  const tableName = selection.table?.name ?? null;
  const loading = Boolean(tableId && !selection.table && !selection.error);

  const tableLabel = useMemo(
    () => tableName || getCustomerText(language, "table"),
    [language, tableName],
  );

  const handleChoose = (orderMode: "DINE_IN" | "TAKEAWAY" | "DELIVERY") => {
    if (tableId && !selection.ready) return;
    if (orderMode === "DINE_IN") {
      if (!tableId || !selection.ready || selection.table?.id !== tableId) return;
      activateCustomerOrderSession({
        mode: "DINE_IN",
        tableId,
        tableName: tableName || undefined,
        source: "TABLE",
      });
      navigate(`/waiter/menu?tableId=${encodeURIComponent(tableId)}&orderMode=DINE_IN`, {
        replace: true,
      });
      return;
    }

    if (orderMode === "DELIVERY") {
      activateCustomerOrderSession({
        mode: "DELIVERY",
        deliverySessionId: null,
        source: "DELIVERY",
      });
      navigate("/delivery/menu?orderMode=DELIVERY", { replace: true });
      return;
    }

    activateCustomerOrderSession({
      mode: "TAKEAWAY",
      tableId: isDeliveryLanding ? null : tableId,
      tableName: isDeliveryLanding ? undefined : tableName || undefined,
      source: isDeliveryLanding ? "DELIVERY" : "TABLE",
    });
    navigate(
      isDeliveryLanding
        ? "/delivery/menu?orderMode=TAKEAWAY"
        : `/waiter/menu${tableId ? `?tableId=${encodeURIComponent(tableId)}&orderMode=TAKEAWAY` : "?orderMode=TAKEAWAY"}`,
      { replace: true },
    );
  };

  if (tableId && !loading && !selection.ready) {
    const closed = selection.table?.isActive === false;
    const title = getCustomerText(language, "tableOrderingUnavailable");
    return (
      <CustomerShell>
        <CustomerHeader title={title} backTo="/" showCart={false} />
        <main>
          <CustomerEmptyState
            title={title}
            description={
              closed
                ? getCustomerText(language, "tableClosedOrdering", { table: tableLabel })
                : getCustomerText(language, "tableOrderingHelp")
            }
            action={
              <Link
                to="/"
                className="rounded-xl border border-border bg-card px-4 py-2 font-medium text-primary"
              >
                {getCustomerText(language, "viewRestaurantWebsite")}
              </Link>
            }
          />
        </main>
      </CustomerShell>
    );
  }

  return (
    <CustomerShell>
      <CustomerHeader
        title={getCustomerText(language, "chooseOrderType")}
        backTo={tableId ? "/waiter" : "/customer/cart"}
        showCart={false}
      />
      <main className="flex min-h-[calc(100vh-80px)] items-center px-4 py-8">
        <div className="mx-auto w-full max-w-md space-y-5">
          <div className="px-1 pb-1">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                {shop.logoUrl ? (
                  <img src={shop.logoUrl} alt="" className="h-10 w-10 object-contain" />
                ) : (
                  <ShoppingBag className="h-6 w-6" />
                )}
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{shop.name}</p>
                <h1 className="text-2xl font-semibold">
                  {getCustomerText(language, "chooseHowToOrder")}
                </h1>
              </div>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              {loading
                ? getCustomerText(language, "checkingYourTable")
                : tableId
                  ? isDeliveryLanding
                    ? getCustomerText(language, "chooseDeliveryOrTakeaway")
                    : getCustomerText(language, "chooseDineInOrTakeawayForTable", {
                        table: tableLabel,
                      })
                  : isDeliveryLanding
                    ? getCustomerText(language, "chooseDeliveryOrTakeaway")
                    : getCustomerText(language, "chooseTakeawayToContinue")}
            </p>
          </div>

          {!isDeliveryLanding && (
            <button
              type="button"
              onClick={() => handleChoose("DINE_IN")}
              disabled={!tableId || !selection.ready || !tableName}
              className="flex w-full items-center gap-4 rounded-3xl border border-border bg-card p-5 text-left shadow-sm transition hover:border-primary/50 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-success/10 text-success">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-semibold">{getCustomerText(language, "dineIn")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {getCustomerText(language, "useNormalMenuPrice")}
                </p>
              </div>
            </button>
          )}

          {isDeliveryLanding && (
            <button
              type="button"
              onClick={() => handleChoose("DELIVERY")}
              disabled={loading}
              className="flex w-full items-center gap-4 rounded-3xl border border-border bg-card p-5 text-left shadow-sm transition hover:border-primary/50 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <ShoppingBag className="h-7 w-7" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-semibold">{getCustomerText(language, "delivery")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {getCustomerText(language, "deliveryFeeSlipReady")}
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleChoose("TAKEAWAY")}
            disabled={loading}
            className="flex w-full items-center gap-4 rounded-3xl border border-border bg-card p-5 text-left shadow-sm transition hover:border-primary/50 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-warning/10 text-warning">
              <UtensilsCrossed className="h-7 w-7" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold">{getCustomerText(language, "takeaway")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {getCustomerText(language, "boxFeePackaging")}
              </p>
            </div>
          </button>
        </div>
      </main>
    </CustomerShell>
  );
}
