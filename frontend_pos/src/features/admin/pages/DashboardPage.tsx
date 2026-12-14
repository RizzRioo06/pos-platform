import { AlertCircle, DollarSign, Package, ShoppingCart } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import * as dashboardApi from "../../../api/dashboardApi";
import { listLowStock } from "../../../api/inventoryApi";
import type { DashboardSummary, InventoryItem, RecentOrder } from "../../../types/domain";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { StatusPill } from "../../../shared/ui/StatusPill";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

const DASHBOARD_LIST_LIMIT = 13;

export function DashboardPage() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [lowStockItems, setLowStockItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);

    try {
      const data = await dashboardApi.getSummary();
      setSummary(data ?? null);
    } catch (error) {
      setSummary(null);
      toast.error(getErrorMessage(error, "Unable to load summary"));
    }

    try {
      const data = await dashboardApi.getRecentOrders(DASHBOARD_LIST_LIMIT);
      setRecentOrders(Array.isArray(data) ? data.slice(0, DASHBOARD_LIST_LIMIT) : []);
    } catch (error) {
      setRecentOrders([]);
      toast.error(getErrorMessage(error, "Unable to load recent orders"));
    }

    try {
      const data = await listLowStock();
      setLowStockItems(Array.isArray(data) ? data : []);
    } catch {
      setLowStockItems([]);
    }

    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="space-y-6">
      <div>
        <h2>Dashboard</h2>
        <p className="mt-1 text-sm text-muted-foreground">{today}</p>
      </div>

      {/* Stat cards */}
      {loading ? (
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
                <p className="text-sm text-muted-foreground">Today's Revenue</p>
                <p className="mt-2 text-2xl font-semibold">
                  {summary ? formatCurrency(summary.todayRevenue) : "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Paid orders only</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <DollarSign className="h-5 w-5 text-primary" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Today's Orders</p>
                <p className="mt-2 text-2xl font-semibold">
                  {summary ? summary.todayOrders : "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Dine-in & takeaway</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/20">
                <ShoppingCart className="h-5 w-5 text-accent" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Pending Orders</p>
                <p className="mt-2 text-2xl font-semibold">
                  {summary ? summary.pendingOrders : "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Open, awaiting prep</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-warning/20">
                <ShoppingCart className="h-5 w-5 text-warning" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Low Stock Items</p>
                <p className="mt-2 text-2xl font-semibold">
                  {summary ? summary.lowStockCount : "—"}
                </p>
                <p className="mt-1 flex items-center gap-1 text-xs text-destructive">
                  {summary && summary.lowStockCount > 0 && (
                    <AlertCircle className="h-3 w-3" />
                  )}
                  {summary && summary.lowStockCount > 0 ? "Needs restocking" : "All stocked"}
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

          {loading ? (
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
                  {recentOrders.map((order) => (
                    <tr
                      key={order.id}
                      className="border-b border-border last:border-0 hover:bg-muted/30 cursor-pointer"
                      onClick={() => navigate(`/admin/order-detail?orderId=${encodeURIComponent(order.id)}`)}
                    >
                      <td className="px-5 py-3 font-mono text-xs text-muted-foreground">
                        #{(order as any).orderNumber ?? order.id.slice(0, 8)}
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

        {/* Low Stock Alerts */}
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <h4>Low Stock Alerts</h4>
            <button
              onClick={() => navigate("/admin/inventory")}
              className="text-sm text-primary hover:underline"
            >
              Manage
            </button>
          </div>

          {loading ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : lowStockItems.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="All stocked"
                description="No ingredients are below their minimum level."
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
