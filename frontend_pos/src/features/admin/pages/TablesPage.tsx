import { useAuthStore } from "../../../stores/authStore";
import { isDeliveryTable } from "../deliveryTable";
import { shopLogoUrl } from "../../../shared/shopProfile";
import { Clipboard, Download, Edit, Plus, Printer, Trash2, X, Eye } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { createTable, deleteTable, listTables, updateTable } from "../../../api/tableApi";
import { getShopSettings, type ShopSettings } from "../../../api/settingsApi";
import { useTableOrders } from "../lib/useOrderHistory";
import { API_BASE_URL } from "../../../api/client";
import { deployment } from "../../../config/runtime";
import type { RestaurantTable, Order } from "../../../types/domain";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { convertSvgBlobToPngBlob, saveBlobAsFile } from "../../../utils/fileDownload";
import { getErrorMessage } from "../../../utils/errors";
import { formatCurrency } from "../../../utils/format";
import {
  isNativeDocumentPrinterAvailable,
  printNativeHtmlDocument,
} from "../../../utils/nativeDocumentPrinter";

const normalizeBaseUrl = (value: string) => value.trim().replace(/\/+$/, "");

const getCustomerBaseUrl = () => {
  return deployment.publicUrl;
};

const getQrUrl = (tableId: string, baseUrl: string) =>
  `${API_BASE_URL}/api/v1/qr/table/${tableId}?baseUrl=${encodeURIComponent(
    normalizeBaseUrl(baseUrl),
  )}`;

const getCustomerUrl = (tableId: string, baseUrl: string) =>
  `${normalizeBaseUrl(baseUrl)}/waiter?tableId=${tableId}`;

const getDeliveryQrUrl = (baseUrl: string) =>
  `${API_BASE_URL}/api/v1/qr/delivery?baseUrl=${encodeURIComponent(normalizeBaseUrl(baseUrl))}`;

const getDeliveryUrl = (baseUrl: string) => `${normalizeBaseUrl(baseUrl)}/delivery`;

import {
  isPayableOrder as isActiveOrder,
  nonTableLinks,
  openOrdersPath,
} from "../lib/orderSessions";
import { getOrderDisplaySummary } from "../lib/orderDisplaySummary";

export function TablesPage() {
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  const navigate = useNavigate();
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const { orders, loading: ordersLoading, loadError: orderError, loadOrders } = useTableOrders();
  const [tableError, setTableError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingTable, setEditingTable] = useState<RestaurantTable | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RestaurantTable | null>(null);
  const [preview, setPreview] = useState<{ source: string; url: string | null }>();
  const [shopSettings, setShopSettings] = useState<ShopSettings | null>(null);
  const [formValues, setFormValues] = useState({
    name: "",
    deliveryLink: false,
    availabilityMode: "AUTO" as RestaurantTable["availabilityMode"],
  });

  const customerBaseUrl = getCustomerBaseUrl();

  const loadData = useCallback(async () => {
    setLoading(true);
    setTableError("");
    try {
      const [tablesData, settingsData] = await Promise.all([listTables(), getShopSettings()]);
      setTables(tablesData ?? []);
      setShopSettings(settingsData);
      setSelectedTableId((currentTableId) => currentTableId ?? tablesData?.[0]?.id ?? null);
    } catch (error) {
      setTables([]);
      setShopSettings(null);
      setTableError(getErrorMessage(error, "Unable to load tables"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const deliveryActiveOrders = useMemo(
    () => orders.filter((order) => isActiveOrder(order) && order.orderType === "DELIVERY"),
    [orders],
  );

  const deliveryActiveTotal = useMemo(
    () => getOrderDisplaySummary(deliveryActiveOrders, []).due.total,
    [deliveryActiveOrders],
  );

  const tableStatusMap = useMemo(() => {
    const map: Record<
      string,
      { status: "OCCUPIED" | "EMPTY" | "DISABLED"; ordersCount: number; total: number }
    > = {};

    const byTable = new Map<string, Order[]>();
    for (const order of orders) {
      if (!order.tableId || !isActiveOrder(order)) continue;
      const group = byTable.get(order.tableId) ?? [];
      group.push(order);
      byTable.set(order.tableId, group);
    }
    tables.forEach((table) => {
      if (isDeliveryTable(table)) {
        map[table.id] = {
          status: !table.isActive
            ? "DISABLED"
            : deliveryActiveOrders.length > 0
              ? "OCCUPIED"
              : "EMPTY",
          ordersCount: deliveryActiveOrders.length,
          total: deliveryActiveTotal,
        };
        return;
      }

      const tableOrders = byTable.get(table.id) ?? [];
      const total = getOrderDisplaySummary(tableOrders, []).due.total;

      map[table.id] = {
        status: !table.isActive ? "DISABLED" : tableOrders.length > 0 ? "OCCUPIED" : "EMPTY",
        ordersCount: tableOrders.length,
        total,
      };
    });

    return map;
  }, [deliveryActiveOrders.length, deliveryActiveTotal, orders, tables]);

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId],
  );

  const selectedTableIsDelivery = isDeliveryTable(selectedTable);

  const qrSource = !selectedTable
    ? null
    : selectedTableIsDelivery
      ? getDeliveryQrUrl(customerBaseUrl)
      : getQrUrl(selectedTable.id, customerBaseUrl);
  const qrPreviewUrl = preview?.source === qrSource ? preview.url : undefined;

  useEffect(() => {
    setPreview(undefined);
    if (!qrSource) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;

    const loadQrPreview = async () => {
      try {
        const response = await fetch(qrSource, { signal: controller.signal });
        if (!response.ok) throw new Error("Unable to load QR preview");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setPreview({ source: qrSource, url: objectUrl });
      } catch (error) {
        if (controller.signal.aborted) return;
        setPreview({ source: qrSource, url: null });
        console.error(error);
      }
    };

    void loadQrPreview();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [qrSource]);

  const nonTableOrders = useMemo(
    () =>
      orders.filter(
        (order) =>
          isActiveOrder(order) &&
          (order.orderType === "DELIVERY" || order.orderType === "TAKEAWAY" || !order.tableId),
      ),
    [orders],
  );

  const nonTableTotal = useMemo(
    () => getOrderDisplaySummary(nonTableOrders, []).due.total,
    [nonTableOrders],
  );

  const openCreate = () => {
    setEditingTable(null);
    setFormValues({ name: "", deliveryLink: false, availabilityMode: "AUTO" });
    setShowForm(true);
  };

  const openEdit = (table: RestaurantTable) => {
    setEditingTable(table);
    setFormValues({
      name: table.name,
      deliveryLink: isDeliveryTable(table),
      availabilityMode: table.availabilityMode,
    });
    setShowForm(true);
  };

  const handleSave = async () => {
    const name = formValues.name.trim();
    if (!name) {
      toast.error("Table name is required");
      return;
    }

    try {
      if (editingTable) {
        const updated = await updateTable(editingTable.id, {
          name,
          availabilityMode: formValues.availabilityMode,
        });
        setTables((prev) => prev.map((table) => (table.id === editingTable.id ? updated : table)));
        toast.success("Table updated");
      } else {
        const created = await createTable({
          deliveryLink: formValues.deliveryLink,
          name,
          availabilityMode: formValues.availabilityMode,
        });
        setTables((prev) => [created, ...prev]);
        setSelectedTableId(created.id);
        toast.success("Table created");
      }
      setShowForm(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save table"));
    }
  };

  const handleToggleTableActive = async (table: RestaurantTable) => {
    try {
      const updated = await updateTable(table.id, {
        availabilityMode: table.isActive ? "MANUAL_CLOSED" : "MANUAL_OPEN",
      });
      setTables((prev) => prev.map((item) => (item.id === table.id ? updated : item)));
      if (selectedTableId === table.id) {
        setSelectedTableId(updated.id);
      }
      toast.success(updated.isActive ? "Table manually opened" : "Table manually closed");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update table status"));
    }
  };

  const handleUseAutomaticSchedule = async (table: RestaurantTable) => {
    try {
      const updated = await updateTable(table.id, { availabilityMode: "AUTO" });
      setTables((prev) => prev.map((item) => (item.id === table.id ? updated : item)));
      toast.success("Table now follows the shop’s automatic schedule");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update table schedule"));
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;

    try {
      await deleteTable(confirmDelete.id);
      setTables((prev) => prev.filter((table) => table.id !== confirmDelete.id));
      if (selectedTableId === confirmDelete.id) {
        setSelectedTableId(tables.find((table) => table.id !== confirmDelete.id)?.id ?? null);
      }
      toast.success("Table deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete table"));
    } finally {
      setConfirmDelete(null);
    }
  };

  const handleDownloadQr = async (table: RestaurantTable) => {
    try {
      const response = await fetch(
        isDeliveryTable(table)
          ? getDeliveryQrUrl(customerBaseUrl)
          : getQrUrl(table.id, customerBaseUrl),
      );
      if (!response.ok) throw new Error("QR download failed");
      const sourceBlob = await response.blob();
      const blob = isDeliveryTable(table) ? sourceBlob : await convertSvgBlobToPngBlob(sourceBlob);
      const extension = "png";
      const fileName = `${table.name.replace(/\s+/g, "-").toLowerCase()}-qr.${extension}`;
      const result = await saveBlobAsFile(blob, fileName);
      toast.success(result === "saved" ? "QR saved to Downloads" : "QR downloaded");
    } catch {
      toast.error("Unable to download QR code");
    }
  };

  const handleCopyCustomerUrl = async (table: RestaurantTable) => {
    try {
      await navigator.clipboard.writeText(
        isDeliveryTable(table)
          ? getDeliveryUrl(customerBaseUrl)
          : getCustomerUrl(table.id, customerBaseUrl),
      );
      toast.success("Customer URL copied");
    } catch {
      toast.error("Unable to copy customer URL");
    }
  };

  const escapeHtml = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const handlePrintQr = async (table: RestaurantTable) => {
    const qrUrl = isDeliveryTable(table)
      ? getDeliveryQrUrl(customerBaseUrl)
      : getQrUrl(table.id, customerBaseUrl);
    const printText = isDeliveryTable(table)
      ? "Scan to order delivery"
      : "Scan to order from this table";
    const wifiSsid = shopSettings?.guestWifi?.ssid?.trim();
    const wifiPassword = shopSettings?.guestWifi?.password?.trim();
    const wifiHtml =
      wifiSsid || wifiPassword
        ? `<p style="margin: 8px 0 0; color: #555; font-size: 14px; line-height: 1.4;">
          ${wifiSsid ? `Wi-Fi: ${escapeHtml(wifiSsid)}<br/>` : ""}
          ${wifiPassword ? `Password: ${escapeHtml(wifiPassword)}` : ""}
        </p>`
        : "";

    const logo = shopLogoUrl(shopSettings?.logoUrl, API_BASE_URL);
    const brandHtml = `<h1>${escapeHtml(shopSettings?.name || "Your shop")}</h1>${deployment.demoMode ? "<p>DEMO - TEMPORARY DATA</p>" : ""}${logo ? `<img src="${escapeHtml(logo)}" alt="" style="width:auto;height:0.65in;margin:0 auto 0.15in" />` : ""}`;
    const printableHtml = `
      <html>
        <head>
          <title>${escapeHtml(table.name)} QR</title>
          <style>
            @page {
              size: 5in 8in;
              margin: 0;
            }
            * {
              box-sizing: border-box;
            }
            html,
            body {
              align-items: center;
              background: #fff;
              display: flex;
              font-family: Arial, sans-serif;
              height: 8in;
              justify-content: center;
              margin: 0;
              width: 5in;
            }
            main {
              align-items: center;
              border: 1px solid #d8d0c8;
              border-radius: 0.16in;
              display: flex;
              flex-direction: column;
              justify-content: center;
              min-height: 7.4in;
              padding: 0.35in;
              text-align: center;
              width: 4.4in;
            }
            img {
              display: block;
              height: auto;
              max-height: 5.4in;
              object-fit: contain;
              width: 3.75in;
            }
            h1 {
              color: #241b16;
              font-size: 28pt;
              margin: 0 0 0.24in;
            }
            p {
              color: #554b44;
              font-size: 14pt;
              margin: 0.2in 0 0;
            }
            @media print {
              html,
              body {
                print-color-adjust: exact;
                -webkit-print-color-adjust: exact;
              }
            }
          </style>
        </head>
        <body>
          <main>
            ${isDeliveryTable(table) ? brandHtml : ""}
            ${isDeliveryTable(table) ? `<h1>${escapeHtml(table.name)}</h1>` : ""}
            <img src="${qrUrl}" alt="${escapeHtml(table.name)} QR code" />
            <p>${escapeHtml(printText)}</p>
            ${wifiHtml}
          </main>
          <script>
            window.onload = () => {
              window.print();
              window.close();
            };
          </script>
        </body>
      </html>
    `;

    if (isNativeDocumentPrinterAvailable()) {
      try {
        const androidHtml = printableHtml.replace(/<script>[\s\S]*?<\/script>/, "");
        await printNativeHtmlDocument(androidHtml, `${table.name} QR`);
      } catch {
        toast.error("Unable to open Android print service.");
      }
      return;
    }

    const printWindow = window.open("", "_blank", "width=600,height=900");
    if (!printWindow) {
      toast.error("Popup blocked. Allow popups to print QR codes.");
      return;
    }

    printWindow.document.write(printableHtml);
    printWindow.document.close();
  };

  if (tableError || orderError)
    return (
      <div role="alert" className="rounded-xl border border-border bg-card p-4">
        Table balances unavailable. {tableError || orderError}{" "}
        <button
          type="button"
          className="font-semibold underline"
          onClick={() => {
            if (tableError) void loadData();
            void loadOrders();
          }}
        >
          Retry
        </button>
      </div>
    );
  if (loading || ordersLoading) return <Skeleton className="h-40" />;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>{isAdmin ? "Table Management" : "Tables"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Restaurant floor layout with live order monitoring
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={openCreate}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
          >
            <Plus className="h-5 w-5" />
            Add Table
          </button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm text-muted-foreground">Total Tables</p>
          <h3 className="mt-2">{tables.length}</h3>
        </div>
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm text-muted-foreground">Occupied Tables</p>
          <h3 className="mt-2">
            {Object.values(tableStatusMap).filter((s) => s.status === "OCCUPIED").length}
          </h3>
        </div>
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm text-muted-foreground">Orders without a table</p>
          <div className="mt-2 flex items-end justify-between gap-3">
            <h3>{nonTableOrders.length}</h3>
            <span className="text-sm font-medium text-primary">
              {formatCurrency(nonTableTotal)}
            </span>
          </div>
        </div>
      </div>

      {nonTableOrders.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">Open orders without a table</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Includes unpaid orders from earlier days.
              </p>
            </div>
            {nonTableLinks(nonTableOrders).map((link) => (
              <button
                key={link.path}
                type="button"
                onClick={() => navigate(link.path)}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              >
                <Eye className="h-4 w-4" />
                {link.label} ({link.count})
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        {tables.length === 0 ? (
          <EmptyState
            title="No tables yet"
            description={isAdmin ? "Create the first table to start managing orders." : undefined}
            action={
              isAdmin && (
                <button
                  onClick={openCreate}
                  className="mt-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
                >
                  Add Table
                </button>
              )
            }
          />
        ) : (
          <div className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 auto-rows-max">
            {tables.map((table) => {
              const status = tableStatusMap[table.id]?.status || "EMPTY";
              const ordersCount = tableStatusMap[table.id]?.ordersCount || 0;
              const total = tableStatusMap[table.id]?.total || 0;

              const statusColors = {
                OCCUPIED: "border-success bg-success/5",
                EMPTY: "border-border bg-card",
                DISABLED: "border-destructive bg-destructive/5",
              };

              return (
                <button
                  key={table.id}
                  onClick={() => setSelectedTableId(table.id)}
                  className={`rounded-lg border-2 p-4 text-left transition-all h-40 ${
                    selectedTableId === table.id ? "ring-2 ring-primary ring-offset-2" : ""
                  } ${statusColors[status]} hover:shadow-md`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-semibold text-lg">{table.name}</h3>
                      <p className="text-xs text-muted-foreground mt-1">{status}</p>
                    </div>
                    <div className="text-right">
                      {status === "OCCUPIED" && (
                        <span className="inline-block rounded-full bg-success/20 px-2 py-1 text-xs font-medium text-success">
                          {ordersCount} order{ordersCount !== 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                  </div>
                  {status === "OCCUPIED" && (
                    <div className="mt-3 pt-3 border-t border-current/10">
                      <p className="text-sm font-medium">{formatCurrency(total)}</p>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Detail Panel */}
        <aside className="rounded-xl border border-border bg-card shadow-sm overflow-hidden flex flex-col">
          {selectedTable ? (
            <>
              {/* Header */}
              <div className="border-b border-border p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-semibold">{selectedTable.name}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {selectedTable.isActive ? "Open" : "Closed"} ·{" "}
                      {selectedTable.availabilitySource === "AUTO" ? "Automatic" : "Manual"}
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedTableId(null)}
                    className="rounded-lg p-1 hover:bg-muted"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                {isAdmin && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      onClick={() => openEdit(selectedTable)}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-3 py-1.5 text-xs text-primary"
                    >
                      <Edit className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      onClick={() => handleToggleTableActive(selectedTable)}
                      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${
                        selectedTable.isActive
                          ? "bg-amber-500/10 text-amber-700"
                          : "bg-success/10 text-success"
                      }`}
                    >
                      {selectedTable.isActive ? "Close manually" : "Open manually"}
                    </button>
                    {selectedTable.availabilityMode !== "AUTO" && (
                      <button
                        onClick={() => handleUseAutomaticSchedule(selectedTable)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-500/10 px-3 py-1.5 text-xs font-medium text-blue-700"
                      >
                        Use automatic
                      </button>
                    )}
                    <button
                      onClick={() => setConfirmDelete(selectedTable)}
                      className="inline-flex items-center gap-1 rounded-lg bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                )}
              </div>

              {/* Scrollable Content */}
              <div className="flex-1 overflow-y-auto space-y-4 p-4">
                {/* Table Info */}
                <div className="space-y-2 text-sm">
                  <p className="text-xs font-semibold text-muted-foreground">TABLE INFORMATION</p>
                  <div className="rounded-lg bg-muted/30 p-3 space-y-1">
                    <p className="flex justify-between">
                      <span className="text-muted-foreground">Status:</span>
                      <span className="font-medium">
                        {selectedTable.isActive ? "Open" : "Closed"}
                      </span>
                    </p>
                    <p className="flex justify-between">
                      <span className="text-muted-foreground">Control:</span>
                      <span className="font-medium">
                        {selectedTable.availabilitySource === "AUTO" ? "Automatic" : "Manual"}
                      </span>
                    </p>
                    <p className="flex justify-between">
                      <span className="text-muted-foreground">Auto hours:</span>
                      <span className="font-medium">
                        {selectedTable.schedule?.opensAt
                          ? selectedTable.schedule.opensAt === "00:00" &&
                            selectedTable.schedule.closesAt === "00:00"
                            ? "All day"
                            : selectedTable.schedule.opensAt +
                              " – " +
                              selectedTable.schedule.closesAt
                          : "Shop hours"}
                      </span>
                    </p>
                    <p className="flex justify-between">
                      <span className="text-muted-foreground">Created:</span>
                      <span className="font-medium text-xs">
                        {selectedTable.createdAt
                          ? new Date(selectedTable.createdAt).toLocaleDateString()
                          : "-"}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">QR CODE</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {selectedTableIsDelivery ? "Delivery ordering" : "Table ordering"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background p-3 text-center">
                    {qrPreviewUrl ? (
                      <img
                        src={qrPreviewUrl}
                        alt={`${selectedTable.name} QR code`}
                        className="mx-auto h-auto w-full max-w-[240px]"
                      />
                    ) : (
                      <div className="mx-auto flex h-[240px] w-full max-w-[240px] items-center justify-center rounded-lg bg-muted/40 text-sm text-muted-foreground">
                        {qrPreviewUrl === null ? "Unable to load QR preview" : "Loading QR preview…"}
                      </div>
                    )}
                    <div className="mt-3 rounded-lg bg-muted/30 p-2 text-left">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Customer link
                      </p>
                      <p className="mt-1 break-all text-xs text-foreground">
                        {selectedTableIsDelivery
                          ? getDeliveryUrl(customerBaseUrl)
                          : getCustomerUrl(selectedTable.id, customerBaseUrl)}
                      </p>
                    </div>
                    {(shopSettings?.guestWifi?.ssid || shopSettings?.guestWifi?.password) && (
                      <div className="mt-3 rounded-lg border border-border bg-muted/10 p-3 text-left text-xs text-muted-foreground">
                        {shopSettings?.guestWifi?.ssid && (
                          <p className="font-medium text-foreground">
                            Wi-Fi: {shopSettings.guestWifi?.ssid}
                          </p>
                        )}
                        {shopSettings?.guestWifi?.password && (
                          <p>Password: {shopSettings.guestWifi?.password}</p>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => handleCopyCustomerUrl(selectedTable)}
                      className="flex-1 rounded-lg bg-muted px-2 py-1.5 text-xs font-medium text-foreground hover:bg-muted/80"
                    >
                      <Clipboard className="h-3.5 w-3.5 inline mr-1" />
                      Copy
                    </button>
                    <button
                      onClick={() => handleDownloadQr(selectedTable)}
                      className="flex-1 rounded-lg bg-primary px-2 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      <Download className="h-3.5 w-3.5 inline mr-1" />
                      Download
                    </button>
                    <button
                      onClick={() => handlePrintQr(selectedTable)}
                      className="flex-1 rounded-lg bg-muted px-2 py-1.5 text-xs font-medium text-foreground hover:bg-muted/80"
                    >
                      <Printer className="h-3.5 w-3.5 inline mr-1" />
                      Print
                    </button>
                  </div>
                </div>

                {/* View Orders Button */}
                {selectedTableIsDelivery && (
                  <button
                    onClick={() => navigate(openOrdersPath("online"))}
                    className="w-full rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    <Eye className="h-4 w-4 inline mr-2" />
                    View Active Orders
                  </button>
                )}

                {!selectedTableIsDelivery &&
                  tableStatusMap[selectedTable.id]?.status === "OCCUPIED" && (
                    <button
                      onClick={() => navigate(`/admin/order-detail?tableId=${selectedTable.id}`)}
                      className="w-full rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                    >
                      <Eye className="h-4 w-4 inline mr-2" />
                      View Active Orders
                    </button>
                  )}
              </div>
            </>
          ) : (
            <EmptyState
              title="No table selected"
              description="Click a table card to view details and manage orders."
            />
          )}
        </aside>
      </div>

      {isAdmin && showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
          <div className="relative w-full max-w-md rounded-xl border border-border bg-card p-6">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-muted/90 text-muted-foreground transition hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            <h3 className="mb-4">{editingTable ? "Edit Table" : "Add Table"}</h3>
            <label className="mb-4 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={formValues.deliveryLink}
                disabled={Boolean(editingTable)}
                onChange={(e) => setFormValues({ ...formValues, deliveryLink: e.target.checked })}
              />
              Delivery QR instead of a dine-in table. This choice stays fixed after creation.
            </label>
            <div className="space-y-4">
              <div>
                <label className="text-sm">Table Name</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  placeholder="Table 1"
                  value={formValues.name}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      name: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-sm">Availability control</label>
                <select
                  value={formValues.availabilityMode}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      availabilityMode: event.target.value as RestaurantTable["availabilityMode"],
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                >
                  <option value="AUTO">Automatic (shop hours)</option>
                  <option value="MANUAL_OPEN">Manually open</option>
                  <option value="MANUAL_CLOSED">Manually closed</option>
                </select>
              </div>
            </div>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="flex-1 rounded-lg bg-muted px-4 py-2 text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="flex-1 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={isAdmin && !!confirmDelete}
        title="Delete table?"
        description="Settle or cancel unpaid orders first. Deleting the table removes its QR destination and keeps past order records."
        confirmText="Delete"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
