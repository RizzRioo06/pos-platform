import { ClipboardList, Plus, Search, Trash2, Utensils, Wallet, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  createDishAdjustment,
  deleteDishAdjustment,
  listDishAdjustments,
  listTodayDishAdjustments,
} from "../../../api/dishAdjustmentApi";
import { listMenuAdmin } from "../../../api/menuApi";
import type { DishAdjustment, MenuItem } from "../../../types/domain";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { formatCurrency, formatDate, formatTime } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { useLanguage } from "../../../contexts/LanguageContext";

const getLineTotal = (adjustment: DishAdjustment) =>
  Number(adjustment.menuItem.price || 0) * adjustment.quantity;

const PAGE_SIZE = 10;

const getLocalizedName = (
  item: { nameEn?: string; nameMy?: string; nameTh?: string },
  language: "EN" | "TH" | "MM",
) => {
  if (language === "TH") return item.nameTh || item.nameEn || item.nameMy || "";
  if (language === "MM") return item.nameMy || item.nameEn || item.nameTh || "";
  return item.nameEn || item.nameMy || item.nameTh || "";
};

export function StaffConsumptionPage() {
  const { language } = useLanguage();
  const [records, setRecords] = useState<DishAdjustment[]>([]);
  const [todayRecords, setTodayRecords] = useState<DishAdjustment[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<DishAdjustment | null>(null);
  const [filterDate, setFilterDate] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [menuSearch, setMenuSearch] = useState("");
  const [selectedMenuItemId, setSelectedMenuItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    document.body.style.overflow = showForm ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [showForm]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [adjustments, today, menu] = await Promise.all([
        filterDate
          ? listDishAdjustments({ start: filterDate, end: filterDate })
          : listDishAdjustments(),
        listTodayDishAdjustments(),
        listMenuAdmin(),
      ]);
      setRecords(adjustments ?? []);
      setTodayRecords(today ?? []);
      setMenuItems((menu ?? []).filter((item) => item.isActive !== false));
    } catch (error) {
      setRecords([]);
      setTodayRecords([]);
      toast.error(getErrorMessage(error, "Unable to load staff consumption"));
    } finally {
      setLoading(false);
    }
  }, [filterDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const todayCost = useMemo(
    () => todayRecords.reduce((sum, record) => sum + getLineTotal(record), 0),
    [todayRecords],
  );

  const todayItems = useMemo(
    () => todayRecords.reduce((sum, record) => sum + record.quantity, 0),
    [todayRecords],
  );

  const filteredRecords = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return records;
    return records.filter((record) =>
      [record.menuItem.nameEn, record.menuItem.nameMy, record.menuItem.nameTh].some((name) =>
        name.toLowerCase().includes(query),
      ),
    );
  }, [records, searchTerm]);

  const filteredMenuItems = useMemo(() => {
    const query = menuSearch.trim().toLowerCase();
    if (!query) return menuItems;
    return menuItems.filter((item) =>
      [item.nameEn, item.nameMy, item.nameTh].some((name) => name.toLowerCase().includes(query)),
    );
  }, [menuItems, menuSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const paginatedRecords = filteredRecords.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [filterDate, searchTerm]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const openCreate = () => {
    setSelectedMenuItemId("");
    setQuantity("1");
    setMenuSearch("");
    setShowForm(true);
  };

  const handleSave = async () => {
    const parsedQuantity = Number(quantity);
    if (!selectedMenuItemId) {
      toast.error("Menu item is required");
      return;
    }
    if (!Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      toast.error("Quantity must be at least 1");
      return;
    }

    setSaving(true);
    try {
      await createDishAdjustment({
        menuItemId: selectedMenuItemId,
        quantity: parsedQuantity,
      });
      toast.success("Staff consumption recorded");
      setShowForm(false);
      await loadData();
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to record staff consumption"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await deleteDishAdjustment(confirmDelete.id);
      toast.success("Staff consumption deleted");
      setConfirmDelete(null);
      await loadData();
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete staff consumption"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Staff Consumption</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Record dishes and drinks consumed by staff
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
        >
          <Plus className="h-5 w-5" />
          Record Staff Consumption
        </button>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Today's Staff Cost</p>
                <h3 className="mt-2">{formatCurrency(todayCost)}</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Selling price used for reporting
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                <Wallet className="h-6 w-6 text-primary" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Today's Total Consumed Items</p>
                <h3 className="mt-2">{todayItems}</h3>
                <p className="mt-1 text-xs text-muted-foreground">Quantity total</p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/10">
                <Utensils className="h-6 w-6 text-success" />
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-2">
          <label className="text-xs uppercase text-muted-foreground">Date</label>
          <input
            type="date"
            className="mt-1 w-44 rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
            value={filterDate}
            onChange={(event) => setFilterDate(event.target.value)}
          />
        </div>
        <div className="min-w-[220px] flex-1">
          <label className="text-xs uppercase text-muted-foreground">Search</label>
          <div className="relative mt-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className="w-full rounded-lg border border-border bg-input-background py-2 pl-9 pr-3 text-sm"
              placeholder="Search menu item"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </div>
        </div>
        <button
          type="button"
          className="h-9 rounded-lg border border-border px-3 text-sm hover:bg-muted/30"
          onClick={() => {
            setFilterDate("");
            setSearchTerm("");
          }}
        >
          Reset
        </button>
      </div>

      {filteredRecords.length === 0 && !loading ? (
        <EmptyState
          title="No staff consumption recorded"
          description="Record consumed menu items to track staff consumption."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
          <table className="w-full">
            <thead className="border-b border-border">
              <tr>
                <th className="px-4 py-3 text-left text-sm text-muted-foreground">Date</th>
                <th className="px-4 py-3 text-left text-sm text-muted-foreground">Menu Item</th>
                <th className="px-4 py-3 text-right text-sm text-muted-foreground">Quantity</th>
                <th className="px-4 py-3 text-right text-sm text-muted-foreground">Unit Price</th>
                <th className="px-4 py-3 text-right text-sm text-muted-foreground">Total Price</th>
                <th className="px-4 py-3 text-right text-sm text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedRecords.map((record) => (
                <tr
                  key={record.id}
                  className="border-b border-border last:border-0 hover:bg-muted/20"
                >
                  <td className="px-4 py-3 text-sm text-muted-foreground">
                    {formatDate(record.createdAt)} {formatTime(record.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-sm">
                    <div className="font-medium">{getLocalizedName(record.menuItem, language)}</div>
                    <div className="text-xs text-muted-foreground">
                      {record.menuItem.hasStockTracking
                        ? `Stock: ${record.menuItem.stock ?? 0}`
                        : "Stock tracking off"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums">
                    {record.quantity}
                  </td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums">
                    {formatCurrency(record.menuItem.price)}
                  </td>
                  <td className="px-4 py-3 text-right text-sm font-semibold tabular-nums">
                    {formatCurrency(getLineTotal(record))}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(record)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-destructive/10 text-destructive hover:bg-destructive/15"
                      aria-label="Delete staff consumption"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              Showing {filteredRecords.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}-
              {Math.min(currentPage * PAGE_SIZE, filteredRecords.length)} of{" "}
              {filteredRecords.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                disabled={currentPage === 1}
                className="rounded-lg border border-border px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                disabled={currentPage === totalPages}
                className="rounded-lg border border-border px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/50 p-4">
          <div className="relative w-full max-w-lg rounded-xl border border-border bg-card shadow-xl">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-muted/90 text-muted-foreground transition hover:bg-muted"
              aria-label="Close staff consumption form"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="border-b border-border px-6 py-4">
              <h3 className="text-base font-semibold">Record Staff Consumption</h3>
            </div>
            <div className="space-y-4 px-6 py-4">
              <div>
                <label className="text-sm">Menu Item</label>
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={menuSearch}
                    onChange={(event) => setMenuSearch(event.target.value)}
                    placeholder="Search menu items"
                    className="w-full rounded-lg border border-border bg-input-background py-2 pl-9 pr-3 text-sm"
                  />
                </div>
                <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-border bg-background">
                  {filteredMenuItems.length === 0 ? (
                    <div className="px-3 py-3 text-sm text-muted-foreground">
                      No menu items found.
                    </div>
                  ) : (
                    filteredMenuItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedMenuItemId(item.id);
                          setMenuSearch(getLocalizedName(item, language));
                        }}
                        className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/30 ${
                          selectedMenuItemId === item.id ? "bg-primary/10 text-primary" : ""
                        }`}
                      >
                        <span>
                          <span className="block font-medium">{getLocalizedName(item, language)}</span>
                          <span className="text-xs text-muted-foreground">
                            {item.hasStockTracking
                              ? `Stock: ${item.stock ?? 0}`
                              : "Stock tracking off"}
                          </span>
                        </span>
                        <span className="text-sm tabular-nums">
                          {formatCurrency(item.price)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
              <div>
                <label className="text-sm">Quantity</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                disabled={saving}
                className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted/30 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
              >
                <ClipboardList className="h-4 w-4" />
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete staff consumption?"
        description="If stock tracking is enabled for this menu item, the consumed quantity will be restored."
        confirmText="Delete"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
        isBusy={deleting}
      />
    </div>
  );
}
