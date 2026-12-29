import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getStockPlan, type PlanningProduct, type StockPlan } from "../../../api/productStockApi";
import { getErrorMessage } from "../../../utils/errors";
import { formatCurrency } from "../../../utils/format";
import { findProducts, productStatus } from "../lib/productStock";
import {
  demandFilters,
  hasDemand,
  planFilters,
  purchaseLineLimit,
  plannedUnits,
  valuation,
  type Coverage,
} from "../lib/replenishment";
import { MAX_PRODUCT_UNITS } from "../catalog";
import { PurchasingTrends } from "./PurchasingTrends";
import { ForecastDetails, ForecastControls } from "./ForecastDetails";

const button =
  "rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
const input = "min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm";
const pageSize = 50;
const views = ["Targets", "Forecast", "Purchasing"] as const;
type View = (typeof views)[number];

export function ReplenishmentPanel() {
  const [plan, setPlan] = useState<StockPlan>();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    getStockPlan()
      .then((result) => {
        if (active) {
          setPlan(result);
          setRefreshing(false);
        }
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err, "Unable to load stock planning."));
      });
    return () => {
      active = false;
    };
  }, [version]);
  function refresh() {
    setRefreshing(true);
    setError("");
    setVersion((v) => v + 1);
  }
  if (error)
    return (
      <p role="alert">
        {error}{" "}
        <button className={button} onClick={refresh}>
          Retry
        </button>
      </p>
    );
  if (!plan) return <p role="status">Loading stock and sales…</p>;
  return (
    <>
      {refreshing && <p role="status">Refreshing stock and sales…</p>}
      <div inert={refreshing} aria-busy={refreshing} className={refreshing ? "opacity-60" : ""}>
        <Plan plan={plan} refresh={refresh} />
      </div>
    </>
  );
}

function StockValue({ title, products }: { title: string; products: PlanningProduct[] }) {
  if (!products.length) return null;
  const { units, known, missing } = valuation(products);
  return (
    <div className="min-w-0 flex-1 rounded-xl border border-border bg-card p-4">
      <h3 className="text-sm text-muted-foreground">
        {title} · {units} units
      </h3>
      <p className="mt-1 break-words text-xl font-semibold tabular-nums">
        {missing && missing === units ? "Unknown" : formatCurrency(known)}
      </p>
      <p className="text-xs text-muted-foreground">
        {missing
          ? (missing < units ? "Partial estimate · " : "") +
            missing +
            (missing === 1 ? " unit" : " units") +
            " without cost"
          : "Estimated at latest receipt cost"}
      </p>
    </div>
  );
}

function Plan({ plan, refresh }: { plan: StockPlan; refresh: () => void }) {
  const { products } = plan;
  const [view, setView] = useState<View>("Targets");
  const [days, setDays] = useState<Coverage>(14);
  const coverage = view === "Forecast" ? days : null;
  const filters: Record<string, (item: PlanningProduct) => boolean> = coverage
    ? demandFilters(coverage)
    : planFilters;
  const [filter, setFilter] = useState("Low or sold out");
  const [supplier, setSupplier] = useState("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [selected, setSelected] = useState<PlanningProduct[]>([]);
  const receiptDate = useMemo(
    () =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone: plan.timeZone,
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    [plan.timeZone],
  );
  const first = selected[0];
  const suppliers = new Map<string, string>();
  for (const item of products)
    if (item.supplierId && item.supplierName) suppliers.set(item.supplierId, item.supplierName);
  const filterSupplier = supplier === "unknown" || suppliers.has(supplier) ? supplier : "";
  const matches = findProducts(products, search, "all").filter(
    (item) => !filterSupplier || filterSupplier === (item.supplierId ?? "unknown"),
  );
  const visible = matches.filter(filters[filter]);
  if (coverage)
    visible.sort((a, b) => (a.forecast.daysLeft ?? Infinity) - (b.forecast.daysLeft ?? Infinity));
  const units = selected.reduce((sum, p) => sum + plannedUnits(p, coverage), 0);
  const estimate = selected.some((p) => p.unitCost === null)
    ? null
    : selected.reduce(
        (sum, p) => sum + plannedUnits(p, coverage) * Math.round(Number(p.unitCost) * 100),
        0,
      ) / 100;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-lg font-semibold">Stock planning</h2>
        <Link className="text-sm text-primary underline" to="/admin/purchase-orders">
          Purchase orders
        </Link>
        <button className={button} onClick={refresh} disabled={!!first}>
          Refresh
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {views.map((name) => (
          <button
            className={button + " aria-pressed:bg-primary aria-pressed:text-primary-foreground"}
            key={name}
            aria-pressed={name === view}
            disabled={
              !!first ||
              (name === "Forecast" && products.some((p) => !p.forecast)) ||
              (name === "Purchasing" && !plan.purchasing)
            }
            onClick={() => {
              if (name === view) return;
              setView(name);
              setFilter(name === "Forecast" ? "All products" : "Low or sold out");
              setLimit(pageSize);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {view === "Purchasing" ? (
        <PurchasingTrends plan={plan} />
      ) : !products.length ? (
        <p>
          No tracked products. Enable stock tracking in the{" "}
          <Link className="underline" to="/admin/menu">
            catalog
          </Link>
          .
        </p>
      ) : (
        <>
          {!coverage && (
            <div className="flex flex-col gap-3 sm:flex-row">
              <StockValue title="Merchandise" products={products.filter((p) => !p.sendToKitchen)} />
              <StockValue
                title="Kitchen products"
                products={products.filter((p) => p.sendToKitchen)}
              />
            </div>
          )}
          <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
            <p>
              Paid units sold from {plan.start} through {plan.end} ({plan.timeZone}).{" "}
              {coverage
                ? "Forecasts assume sales continue at the same daily rate."
                : "Slow moving means at most one sold with stock recorded throughout."}
            </p>
            {coverage && (
              <ForecastControls coverage={coverage} disabled={!!first} change={setDays} />
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                className={input}
                type="search"
                placeholder="Product, SKU, barcode or category"
                aria-label="Search stock plan"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(pageSize);
                }}
              />
              <select
                aria-label="Latest supplier"
                className={input}
                value={filterSupplier}
                onChange={(e) => {
                  setSupplier(e.target.value);
                  setLimit(pageSize);
                }}
              >
                <option value="">All suppliers</option>
                <option value="unknown">No active supplier on latest receipt</option>
                {[...suppliers]
                  .sort((a, b) => a[1].localeCompare(b[1]))
                  .map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.keys(filters).map((key) => (
                <button
                  key={key}
                  className={
                    button +
                    " aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
                  }
                  aria-pressed={filter === key}
                  onClick={() => {
                    setFilter(key);
                    setLimit(pageSize);
                  }}
                >
                  {key} · {matches.filter(filters[key]).length}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {coverage ? (
                "Select products from one supplier. Clear the selection to change the period or view. Restock targets stay unchanged."
              ) : (
                <>
                  Select low or sold-out products from one supplier. Suggested units fill the target
                  after open deliveries. Set missing targets in the{" "}
                  <Link className="underline" to="/admin/menu">
                    catalog
                  </Link>
                  .
                </>
              )}
            </p>
            {first && (
              <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-primary bg-card p-3 shadow-sm">
                <p className="min-w-0 flex-auto break-words" role="status">
                  <strong>{first.supplierName ?? "Choose supplier at review"}</strong> ·{" "}
                  {selected.length}/{purchaseLineLimit} selected · {units} units ·{" "}
                  {estimate === null ? "Cost incomplete" : "Est. " + formatCurrency(estimate)}
                </p>
                <button className={button} onClick={() => setSelected([])}>
                  Clear
                </button>
                <Link
                  className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground"
                  to={
                    "/admin/purchase-orders?reorder=" +
                    selected.map((p) => p.id).join(",") +
                    (coverage ? "&coverage=" + coverage : "")
                  }
                >
                  Review purchase
                </Link>
              </div>
            )}
            {!visible.length && (
              <p role="status" className="py-6 text-center">
                No products match this view.
              </p>
            )}
            <div className="divide-y divide-border">
              {visible.slice(0, limit).map((item) => {
                const checked = selected.includes(item);
                const blocked =
                  !!first &&
                  !checked &&
                  (selected.length >= purchaseLineLimit || first.supplierId !== item.supplierId);
                return (
                  <PlanRow
                    key={item.id}
                    item={item}
                    coverage={coverage}
                    received={
                      item.receivedAt ? receiptDate.format(new Date(item.receivedAt)) : null
                    }
                    checked={checked}
                    disabled={blocked}
                    toggle={() =>
                      setSelected(
                        checked ? selected.filter((p) => p !== item) : [...selected, item],
                      )
                    }
                  />
                );
              })}
            </div>
            {limit < visible.length && (
              <button className={button} onClick={() => setLimit(limit + pageSize)}>
                Show more
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function PlanRow({
  item,
  coverage,
  received,
  checked,
  disabled,
  toggle,
}: {
  item: PlanningProduct;
  coverage: Coverage | null;
  received: string | null;
  checked: boolean;
  disabled: boolean;
  toggle: () => void;
}) {
  const status = productStatus(item);
  const needed = plannedUnits(item, coverage);
  let note = "No reorder";
  if (needed) note = "Order " + needed;
  else if (coverage) note = hasDemand(item) ? "Covered" : "No estimate";
  else if (!item.initialStock) note = "No target";
  else if (planFilters["Covered by deliveries"](item)) note = "Covered";
  return (
    <div className="grid grid-cols-2 items-center gap-3 py-4 tabular-nums md:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr]">
      <div className="col-span-full min-w-0 break-words md:col-span-1">
        <p className="font-medium">
          {item.nameEn} {item.sku && <span className="font-mono text-xs">{item.sku}</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          {item.category.nameEn} · {item.supplierName ?? "No active supplier"}
          {received && " · Received " + received}
        </p>
        <p className="mt-1 text-xs">
          {item.unitsSold} sold{item.slowMoving && " · Slow moving"}
          {!item.isAvailable && item.stock > 0 && " · Unavailable"}
        </p>
        {coverage && <ForecastDetails item={item} />}
      </div>
      <div>
        <p>
          {item.stock} on hand {status === "empty" ? "· Sold out" : status === "low" ? "· Low" : ""}
        </p>
        <p className="text-xs text-muted-foreground">
          {item.onOrder} incoming · Target {item.initialStock || "—"}
        </p>
      </div>
      <div className="break-words">
        <p>
          {item.stockValue === null
            ? "Value unknown"
            : formatCurrency(Number(item.stockValue)) + " in stock"}
        </p>
        <p className="text-xs text-muted-foreground">
          {item.unitCost === null
            ? "No unit cost"
            : formatCurrency(Number(item.unitCost)) + " per unit"}
        </p>
      </div>
      {needed > MAX_PRODUCT_UNITS ? (
        <p>Exceeds order limit</p>
      ) : needed ? (
        <label className="col-span-full flex items-center gap-2 rounded-lg bg-muted px-3 py-2 font-medium has-disabled:opacity-50 md:col-span-1">
          <input
            type="checkbox"
            className="h-4 w-4"
            aria-label={"Order " + needed + " for " + item.nameEn + " " + (item.sku ?? "")}
            checked={checked}
            disabled={disabled}
            onChange={toggle}
          />
          {note}
        </label>
      ) : (
        <span className="text-muted-foreground">{note}</span>
      )}
    </div>
  );
}
