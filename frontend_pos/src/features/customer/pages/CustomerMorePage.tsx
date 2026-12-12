import { API_BASE_URL } from "../../../api/client";
import { shopLogoUrl } from "../../../shared/shopProfile";
import {
  ExternalLink,
  Globe,
  ListOrdered,
  MapPin,
  Phone,
  Share2,
  Store,
  UtensilsCrossed,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getShopSettings, type ShopSettings } from "../../../api/settingsApi";
import { useLanguage } from "../../../contexts/LanguageContext";
import { getErrorMessage } from "../../../utils/errors";
import { BottomNav } from "../components/BottomNav";
import { CustomerHeader } from "../components/CustomerHeader";
import { CustomerShell } from "../components/CustomerShell";
import { useCustomerCart } from "../CustomerCartContext";
import { getCustomerText } from "../customerI18n";
import { getCustomerMenuPath, getCustomerOrderSession } from "../customerSessionOrders";

const LANGUAGE_OPTIONS = ["EN", "MM", "TH"] as const;

const getModeLabel = (mode: "DINE_IN" | "TAKEAWAY" | "DELIVERY", language: "EN" | "MM" | "TH") => {
  switch (mode) {
    case "DINE_IN":
      return getCustomerText(language, "dineIn");
    case "DELIVERY":
      return getCustomerText(language, "delivery");
    default:
      return getCustomerText(language, "takeaway");
  }
};

const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
    {children}
  </h2>
);

const InfoRow = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-start justify-between gap-4 py-3">
    <span className="text-sm text-muted-foreground">{label}</span>
    <span className="text-right text-sm font-medium text-foreground">{value}</span>
  </div>
);

export function CustomerMorePage() {
  const navigate = useNavigate();
  const { language, setLanguage } = useLanguage();
  const { orderMode, orderSource, tableId, table, identity } = useCustomerCart();
  const [shop, setShop] = useState<ShopSettings | null>(null);
  const session = useMemo(() => getCustomerOrderSession(), []);
  const backTo = getCustomerMenuPath(
    identity ?? {
      mode: orderMode,
      source: orderSource,
      tableId,
    },
  );

  useEffect(() => {
    let active = true;
    void getShopSettings()
      .then((settings) => {
        if (active) setShop(settings);
      })
      .catch((error) => {
        console.error(getErrorMessage(error, "Unable to load shop info"));
      });

    return () => {
      active = false;
    };
  }, []);

  const tableLabel =
    table?.name ||
    (session?.tableId === identity?.tableId ? session?.tableName : null) ||
    (tableId ? `Table ${tableId}` : null);
  const helpMessage =
    orderMode === "DINE_IN"
      ? getCustomerText(language, "askStaffForAssistance")
      : shop?.phone
        ? getCustomerText(language, "contactUsAt", { phone: shop.phone })
        : getCustomerText(language, "contactShopDirectly");

  return (
    <CustomerShell>
      <CustomerHeader title={getCustomerText(language, "moreTitle")} backTo={backTo} />
      <main className="space-y-6 px-4 py-5 pb-28">
        <section className="space-y-3">
          <SectionTitle>{getCustomerText(language, "accountSession")}</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                <UtensilsCrossed className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold">{getCustomerText(language, "sessionInfo")}</p>
                <p className="text-xs text-muted-foreground">
                  {getCustomerText(language, "currentOrderingContext")}
                </p>
              </div>
            </div>
            <div className="divide-y divide-border px-4">
              {shopLogoUrl(shop?.logoUrl, API_BASE_URL) && (
                <img
                  src={shopLogoUrl(shop?.logoUrl, API_BASE_URL)!}
                  alt={`${shop?.name} logo`}
                  className="mx-auto my-3 h-20 w-20 object-contain"
                />
              )}

              <InfoRow
                label={getCustomerText(language, "currentMode")}
                value={getModeLabel(orderMode, language)}
              />
              {orderMode === "DINE_IN" && tableLabel && (
                <InfoRow label={getCustomerText(language, "table")} value={tableLabel} />
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate("/customer/orders")}
            className="flex w-full items-center justify-between rounded-xl border border-border bg-card px-4 py-4 text-left shadow-sm transition hover:bg-muted/40"
          >
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                <ListOrdered className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold">{getCustomerText(language, "myOrders")}</p>
                <p className="text-xs text-muted-foreground">
                  {getCustomerText(language, "viewCurrentOrderStatus")}
                </p>
              </div>
            </div>
            <span className="text-sm font-medium text-primary">
              {getCustomerText(language, "open")}
            </span>
          </button>
        </section>

        <section className="space-y-3">
          <SectionTitle>{getCustomerText(language, "preferences")}</SectionTitle>
          <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                <Globe className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold">{getCustomerText(language, "language")}</p>
                <p className="text-xs text-muted-foreground">
                  {getCustomerText(language, "choosePreferredLanguage")}
                </p>
              </div>
            </div>
            <div className="mt-4 inline-flex w-full rounded-xl border border-border bg-muted/30 p-1">
              {LANGUAGE_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setLanguage(option)}
                  className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    language === option
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <SectionTitle>{getCustomerText(language, "shop")}</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                <Store className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold">{getCustomerText(language, "shopInfo")}</p>
                <p className="text-xs text-muted-foreground">
                  {getCustomerText(language, "basicShopInfo")}
                </p>
              </div>
            </div>
            <div className="divide-y divide-border px-4">
              <InfoRow label={getCustomerText(language, "shopName")} value={shop?.name || "Shop"} />
              {shop?.address && (
                <InfoRow label={getCustomerText(language, "address")} value={shop.address} />
              )}
              {shop?.phone && (
                <InfoRow label={getCustomerText(language, "phone")} value={shop.phone} />
              )}
              {shop?.email && (
                <InfoRow label={getCustomerText(language, "contactEmail")} value={shop.email} />
              )}
              {shop?.websiteUrl && (
                <a
                  href={shop.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block py-3 text-sm text-primary underline"
                >
                  {getCustomerText(language, "visitWebsite")}
                </a>
              )}
              {shop?.guestWifi && (
                <div className="py-3" aria-label="Guest Wi-Fi">
                  <p className="text-sm font-medium">{getCustomerText(language, "guestWifi")}</p>
                  <InfoRow
                    label={getCustomerText(language, "wifiNetwork")}
                    value={shop.guestWifi.ssid}
                  />
                  {shop.guestWifi.password && (
                    <InfoRow
                      label={getCustomerText(language, "wifiPassword")}
                      value={shop.guestWifi.password}
                    />
                  )}
                </div>
              )}
              {(shop?.mapLink || shop?.facebookLink) && (
                <div className="flex flex-wrap gap-3 py-3">
                  {shop.mapLink && (
                    <a
                      href={shop.mapLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-primary transition hover:bg-muted/40"
                    >
                      <MapPin className="h-4 w-4" />
                      View on map
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {shop.facebookLink && (
                    <a
                      href={shop.facebookLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-primary transition hover:bg-muted/40"
                    >
                      <Share2 className="h-4 w-4" />
                      Facebook
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              )}
              <div className="py-3">
                <p className="text-sm text-muted-foreground">
                  {getCustomerText(language, "availableServices")}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[
                    getCustomerText(language, "dineIn"),
                    getCustomerText(language, "takeaway"),
                    getCustomerText(language, "delivery"),
                  ].map((service) => (
                    <span
                      key={service}
                      className="rounded-full border border-border bg-muted/40 px-3 py-1 text-xs font-medium text-foreground"
                    >
                      {service}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <SectionTitle>{getCustomerText(language, "support")}</SectionTitle>
          <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                <Phone className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold">{getCustomerText(language, "needHelp")}</p>
                <p className="mt-1 text-sm text-muted-foreground">{helpMessage}</p>
              </div>
            </div>
          </div>
        </section>
      </main>
      <BottomNav />
    </CustomerShell>
  );
}
