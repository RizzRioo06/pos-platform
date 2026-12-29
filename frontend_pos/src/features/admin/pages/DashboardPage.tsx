import { AlertCircle, DollarSign, Package, ShoppingCart } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import * as dashboardApi from "../../../api/dashboardApi";
import { listLowStock } from "../../../api/inventoryApi";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { StatusPill } from "../../../shared/ui/StatusPill";
import { formatCurrency } from "../../../utils/format";

const DASHBOARD_LIST_LIMIT = 13;

const orderPath = (id: string) => `/admin/order-detail?orderId=${encodeURIComponent(id)}`;
const readRecentOrders = () => dashboardApi.getRecentOrders(DASHBOARD_LIST_LIMIT);

// A slow or failed section should not block the other operational links.
function useDashboardSection<T>(read: () => Promise<T>) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    read().then(
      (value) => {
        if (!active) return;
        if (value == null) setFailed(true);
        else setData(value);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [read, attempt]);
  const retry = () => {
    setFailed(false);
    setAttempt((previous) => previous + 1);
  };
  return { data, failed, retry };
}

function SectionError({ name, retry }: { name: string; retry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-5 py-2 text-sm"
    >
      Unable to load {name}.
      <button
        type="button"
        aria-label={"Retry " + name}
        className="min-h-11 px-2 font-medium text-primary hover:underline"
        onClick={retry}
      >
        Retry
      </button>
    </div>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const overview = useDashboardSection(dashboardApi.getSummary);
  const recent = useDashboardSection(readRecentOrders);
  const ingredients = useDashboardSection(listLowStock);
  const summary = overview.data;
  const recentOrders = recent.data;
  const lowStockItems = ingredients.data;

  const today = summary?.shopDay
    ? new Date(summary.shopDay + "T00:00:00Z").toLocaleDateString("en-GB", {
        timeZone: "UTC",
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "Shop overview";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2>Dashboard</h2>
          <p className="mt-1 text-sm text-muted-foreground">{today}</p>
        </div>
        <Link
          className="py-2 text-sm font-medium text-primary hover:underline"
          to="/admin/settings?section=setup"
        >
          Check shop setup
        </Link>
      </div>

      {!!summary?.lowProductCount && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-5 py-3 text-sm">
          <p className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-destructive" />
            {summary.lowProductCount}{" "}
            {summary.lowProductCount === 1 ? "product is" : "products are"} low or sold out
          </p>
          <button
            className="font-medium text-primary hover:underline"
            onClick={() => navigate("/admin/product-stock?plan=1")}
          >
            Review stock and deliveries
          </button>
        </div>
      )}

      {/* Stat cards */}
      {overview.failed ? (
        <SectionError name="summary" retry={overview.retry} />
      ) : !summary ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Today's gross sales</p>
                <p className="mt-2 text-2xl font-semibold">
                  {formatCurrency(summary.todayRevenue)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {summary?.todayNetSales == null ? (
                    "Before refunds"
                  ) : (
                    <>
                      Refunds {formatCurrency(summary.todayRefunds ?? 0)} · Net{" "}
                      {formatCurrency(summary.todayNetSales)}
                    </>
                  )}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <DollarSign className="h-5 w-5 text-primary" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Orders paid today</p>
                <p className="mt-2 text-2xl font-semibold">{summary.todayOrders}</p>
                <p className="mt-1 text-xs text-muted-foreground">All order types</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/20">
                <ShoppingCart className="h-5 w-5 text-accent" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Open orders</p>
                <p className="mt-2 text-2xl font-semibold">{summary.pendingOrders}</p>
                <p className="mt-1 text-xs text-muted-foreground">Includes earlier days</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-warning/20">
                <ShoppingCart className="h-5 w-5 text-warning" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Ingredients running low</p>
                <p className="mt-2 text-2xl font-semibold">{summary.lowStockCount}</p>
                <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  {summary.lowStockCount > 0 && <AlertCircle className="h-3 w-3" />}
                  {summary.lowStockCount > 0 ? "Needs restocking" : "None at or below minimum"}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10">
                <Package className="h-5 w-5 text-destructive" />
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent Orders */}
        <div className="lg:col-span-2 rounded-xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <h4>Recent Orders</h4>
            <button
              onClick={() => navigate("/admin/orders")}
              className="text-sm text-primary hover:underline"
            >
              View all
            </button>
          </div>

          {recent.failed ? (
            <SectionError name="recent orders" retry={recent.retry} />
          ) : !recentOrders ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : recentOrders.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No orders yet"
                description="Orders will appear here as soon as customers place them."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">
                      Order
                    </th>
                    <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">
                      Customer
                    </th>
                    <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">
                      Items
                    </th>
                    <th className="px-5 py-3 text-right text-xs font-medium text-muted-foreground">
                      Amount
                    </th>
                    <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.slice(0, DASHBOARD_LIST_LIMIT).map((order) => (
                    <tr
                      key={order.id}
                      className="border-b border-border last:border-0 hover:bg-muted/30 cursor-pointer"
                      onClick={() => navigate(orderPath(order.id))}
                    >
                      <td className="px-5 py-3 font-mono text-xs text-muted-foreground">
                        <Link
                          to={orderPath(order.id)}
                          onClick={(event) => event.stopPropagation()}
                          className="font-medium text-primary underline-offset-2 hover:underline focus-visible:underline"
                        >
                          #{order.orderNumber ?? order.id.slice(0, 8)}
                        </Link>
                      </td>
                      <td className="px-5 py-3">{order.customer}</td>
                      <td className="px-5 py-3 text-muted-foreground">{order.itemsSummary}</td>
                      <td className="px-5 py-3 text-right">{formatCurrency(order.amount)}</td>
                      <td className="px-5 py-3">
                        <StatusPill
                          label={order.status}
                          tone={
                            order.status === "COMPLETED"
                              ? "success"
                              : order.status === "OPEN"
                                ? "warning"
                                : order.status === "CANCELLED"
                                  ? "neutral"
                                  : "info"
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Ingredient alerts */}
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <h4>Ingredient alerts</h4>
            <button
              onClick={() => navigate("/admin/inventory")}
              className="text-sm text-primary hover:underline"
            >
              Manage
            </button>
          </div>

          {ingredients.failed ? (
            <SectionError name="ingredient alerts" retry={ingredients.retry} />
          ) : !lowStockItems ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : lowStockItems.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="Ingredients stocked"
                description="No ingredients are at or below their minimum level."
              />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {lowStockItems.slice(0, DASHBOARD_LIST_LIMIT).map((item) => (
                <div key={item.id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <p className="text-sm font-medium">{item.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Min: {item.minimum_stock} {item.unit}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-destructive">
                      {item.current_stock} {item.unit}
                    </p>
                    <p className="text-xs text-muted-foreground">remaining</p>
                  </div>
                </div>
              ))}
              {lowStockItems.length > DASHBOARD_LIST_LIMIT && (
                <div className="px-5 py-3 text-center">
                  <button
                    type="button"
                    onClick={() => navigate("/admin/inventory")}
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    More
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
