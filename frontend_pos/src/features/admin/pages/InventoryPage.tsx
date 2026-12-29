import { CURRENCY_CODE } from "../../../utils/format";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Edit,
  Package,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  createInventoryItem,
  deleteInventoryItem,
  listIngredientTransactions,
  listInventory,
  restockInventory,
  restoreInventoryItem,
  useInventory as recordInventoryUse,
  updateInventoryItem,
  wasteInventory,
} from "../../../api/inventoryApi";
import type { InventoryItem, InventoryTransaction } from "../../../types/domain";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { getErrorMessage } from "../../../utils/errors";

interface InventoryFormValues {
  name: string;
  unit: string;
  current_stock: string;
  initial_cost?: string;
  minimum_stock: string;
}

const formatTransactionDate = (value?: string) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
};

const PAGE_SIZE = 10;
const DEFAULT_INGREDIENT_UNIT_OPTIONS = [
  { value: "g", label: "ဂရမ်" },
  { value: "kg", label: "ကီလိုဂရမ်" },
  { value: "ml", label: "မီလီလီတာ" },
  { value: "l", label: "လီတာ" },
  { value: "pcs", label: "ခု" },
  { value: "pack", label: "ထုပ်" },
  { value: "bag", label: "အိတ်" },
  { value: "box", label: "ဘူး/သေတ္တာ" },
  { value: "bottle", label: "ပုလင်း" },
  { value: "can", label: "ဗူး" },
  { value: "tbsp", label: "စားပွဲတင်ဇွန်း" },
  { value: "tsp", label: "လက်ဖက်ရည်ဇွန်း" },
];
const DEFAULT_INGREDIENT_UNIT_LABELS = Object.fromEntries(
  DEFAULT_INGREDIENT_UNIT_OPTIONS.map((option) => [option.value, option.label]),
);
const CUSTOM_INGREDIENT_UNITS_STORAGE_KEY = "inventory.customIngredientUnits";

const loadCustomIngredientUnits = () => {
  try {
    const rawValue = window.localStorage.getItem(CUSTOM_INGREDIENT_UNITS_STORAGE_KEY);
    if (!rawValue) return [];
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((unit): unit is string => typeof unit === "string" && !!unit.trim());
  } catch {
    return [];
  }
};
const getIngredientUnitLabel = (unit: string) =>
  DEFAULT_INGREDIENT_UNIT_LABELS[unit.trim()] ?? unit;
const formatIngredientQuantity = (quantity: number, unit: string) =>
  `${quantity} ${getIngredientUnitLabel(unit)}`.trim();

export function InventoryPage() {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<InventoryItem | null>(null);
  const [restockTarget, setRestockTarget] = useState<InventoryItem | null>(null);
  const [restockQty, setRestockQty] = useState("");
  const [restockCost, setRestockCost] = useState("");
  const [restockNotes, setRestockNotes] = useState("");
  const [useTarget, setUseTarget] = useState<InventoryItem | null>(null);
  const [useQty, setUseQty] = useState("");
  const [useNotes, setUseNotes] = useState("");
  const [wasteTarget, setWasteTarget] = useState<InventoryItem | null>(null);
  const [wasteQty, setWasteQty] = useState("");
  const [wasteNotes, setWasteNotes] = useState("");

  const overlayOpen = showForm || !!restockTarget || !!useTarget || !!wasteTarget;

  useEffect(() => {
    document.body.style.overflow = overlayOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [overlayOpen]);

  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [transactionsLoading, setTransactionsLoading] = useState(false);
  const [transactionsError, setTransactionsError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "LOW" | "GOOD">("ALL");
  const [showArchived, setShowArchived] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [customUnitOptions, setCustomUnitOptions] = useState<string[]>(
    loadCustomIngredientUnits,
  );
  const [unitDropdownOpen, setUnitDropdownOpen] = useState(false);
  const unitDropdownRef = useRef<HTMLDivElement>(null);
  const [formValues, setFormValues] = useState<InventoryFormValues>({
    name: "",
    unit: "",
    current_stock: "",
    minimum_stock: "",
    initial_cost: "",
  });

  useEffect(() => {
    let isMounted = true;

    const loadInventory = async () => {
      try {
        const data = await listInventory(showArchived);
        if (isMounted) {
          setInventory(
            showArchived ? (data ?? []).filter((item) => item.is_active === false) : (data ?? []),
          );
        }
      } catch (error) {
        if (isMounted) {
          setInventory([]);
          toast.error(getErrorMessage(error, "Unable to load inventory"));
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void loadInventory();

    return () => {
      isMounted = false;
    };
  }, [showArchived]);

  const lowStockItems = useMemo(
    () =>
      inventory.filter(
        (item) => item.is_active !== false && item.current_stock < item.minimum_stock,
      ),
    [inventory],
  );
  const unitOptions = useMemo(() => {
    const units = new Set(
      DEFAULT_INGREDIENT_UNIT_OPTIONS.map((option) => option.value),
    );
    customUnitOptions.forEach((unit) => {
      const trimmedUnit = unit.trim();
      if (trimmedUnit) units.add(trimmedUnit);
    });
    inventory.forEach((item) => {
      const unit = item.unit.trim();
      if (unit) units.add(unit);
    });
    return Array.from(units).sort((a, b) => a.localeCompare(b));
  }, [customUnitOptions, inventory]);
  const filteredUnitOptions = useMemo(() => {
    const query = formValues.unit.trim().toLowerCase();
    if (!query) return unitOptions;

    return unitOptions.filter((unit) => {
      const label = getIngredientUnitLabel(unit).toLowerCase();
      return unit.toLowerCase().includes(query) || label.includes(query);
    });
  }, [formValues.unit, unitOptions]);
  const unitChangedWhileEditing =
    !!editingItem && formValues.unit.trim() !== editingItem.unit.trim();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (unitDropdownRef.current && !unitDropdownRef.current.contains(event.target as Node)) {
        setUnitDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const rememberCustomUnit = (unit: string) => {
    const trimmedUnit = unit.trim();
    if (!trimmedUnit || DEFAULT_INGREDIENT_UNIT_LABELS[trimmedUnit]) return;

    setCustomUnitOptions((prev) => {
      if (prev.some((existing) => existing.toLowerCase() === trimmedUnit.toLowerCase())) {
        return prev;
      }

      const next = [...prev, trimmedUnit].sort((a, b) => a.localeCompare(b));
      window.localStorage.setItem(
        CUSTOM_INGREDIENT_UNITS_STORAGE_KEY,
        JSON.stringify(next),
      );
      return next;
    });
  };

  const filteredInventory = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return inventory.filter((item) => {
      if (statusFilter === "LOW" && item.current_stock >= item.minimum_stock) {
        return false;
      }
      if (statusFilter === "GOOD" && item.current_stock < item.minimum_stock) {
        return false;
      }
      if (!query) return true;
      const name = item.name.toLowerCase();
      return name.includes(query);
    });
  }, [inventory, searchTerm, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredInventory.length / PAGE_SIZE));
  const paginatedInventory = useMemo(() => {
    const startIndex = (currentPage - 1) * PAGE_SIZE;
    return filteredInventory.slice(startIndex, startIndex + PAGE_SIZE);
  }, [currentPage, filteredInventory]);
  const pageNumbers = useMemo(
    () => Array.from({ length: totalPages }, (_, index) => index + 1),
    [totalPages],
  );

  useEffect(() => {
    setCurrentPage(1);
    setSelectedItem(null);
    setTransactions([]);
    setTransactionsError(null);
  }, [searchTerm, statusFilter, showArchived]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const openCreate = () => {
    setEditingItem(null);
    setFormValues({
      name: "",
      unit: "",
      current_stock: "",
      initial_cost: "",
      minimum_stock: "",
    });
    setUnitDropdownOpen(false);
    setShowForm(true);
  };

  const openEdit = (item: InventoryItem) => {
    setEditingItem(item);
    setFormValues({
      name: item.name,
      unit: item.unit,
      current_stock: item.current_stock.toString(),
      initial_cost: "",
      minimum_stock: item.minimum_stock.toString(),
    });
    setUnitDropdownOpen(false);
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!formValues.name.trim()) {
      toast.error("Ingredient name is required");
      return;
    }
    if (!formValues.unit.trim()) {
      toast.error("Unit is required");
      return;
    }

    const payload = {
      name: formValues.name.trim(),
      unit: formValues.unit.trim(),
      minimum_stock: Number(formValues.minimum_stock || 0),
    };

    try {
      if (editingItem) {
        const updated = await updateInventoryItem(editingItem.id, payload);
        setInventory((prev) =>
          prev.map((item) => (item.id === editingItem.id ? updated : item)),
        );
        toast.success("Ingredient updated");
        rememberCustomUnit(payload.unit);
      } else {
        const initialStock = Number(formValues.current_stock || 0);
        if (initialStock > 0) {
          const costNum = Number(formValues.initial_cost || 0);
          if (!costNum || costNum <= 0) {
            toast.error("Enter a valid initial cost for initial stock");
            return;
          }
        }

        if (initialStock > 0) {
          const costNum = Number(formValues.initial_cost || 0);
          if (!costNum || costNum <= 0) {
            toast.error("Enter a valid initial cost for initial stock");
            return;
          }
        }

        const createPayload = {
          ...payload,
          current_stock: initialStock,
          initial_cost: initialStock > 0 ? Number(formValues.initial_cost) : undefined,
        };

        const created = await createInventoryItem(createPayload);
        setInventory((prev) => [created, ...prev]);
        toast.success("Ingredient added");
        rememberCustomUnit(payload.unit);
      }
      setShowForm(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save ingredient"));
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      const result = await deleteInventoryItem(confirmDelete.id);
      setInventory((prev) => prev.filter((item) => item.id !== confirmDelete.id));
      toast.success(
        result.disposition === "ARCHIVED" ? "Ingredient archived" : "Ingredient deleted",
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete ingredient"));
    } finally {
      setConfirmDelete(null);
    }
  };

  const handleRestore = async (item: InventoryItem) => {
    try {
      await restoreInventoryItem(item.id);
      setInventory((prev) => prev.filter((entry) => entry.id !== item.id));
      toast.success("Ingredient restored");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to restore ingredient"));
    }
  };

  const handleRestock = async () => {
    if (!restockTarget) return;
    const qty = Number(restockQty);
    const cost = Number(restockCost);
    if (!qty || qty <= 0) {
      toast.error("Enter a valid restock quantity");
      return;
    }
    if (!cost || cost <= 0) {
      toast.error("Enter a valid cost");
      return;
    }

    try {
      const updated = await restockInventory({
        ingredientId: restockTarget.id,
        quantity: qty,
        cost,
        note: restockNotes.trim() || undefined,
      });
      setInventory((prev) =>
        prev.map((item) => (item.id === restockTarget.id ? updated : item)),
      );
      toast.success("Stock updated");
      setRestockTarget(null);
      setRestockQty("");
      setRestockCost("");
      setRestockNotes("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to restock"));
    }
  };

  const handleUse = async () => {
    if (!useTarget) return;
    const qty = Number(useQty);
    if (!qty || qty <= 0) {
      toast.error("Enter a valid usage quantity");
      return;
    }

    try {
      const updated = await recordInventoryUse({
        ingredientId: useTarget.id,
        quantity: qty,
        note: useNotes.trim() || undefined,
      });
      setInventory((prev) =>
        prev.map((item) => (item.id === useTarget.id ? updated : item)),
      );
      toast.success("Usage recorded");
      setUseTarget(null);
      setUseQty("");
      setUseNotes("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to record usage"));
    }
  };

  const handleWaste = async () => {
    if (!wasteTarget) return;
    const qty = Number(wasteQty);
    if (!qty || qty <= 0) {
      toast.error("Enter a valid waste quantity");
      return;
    }

    try {
      const updated = await wasteInventory({
        ingredientId: wasteTarget.id,
        quantity: qty,
        note: wasteNotes.trim() || undefined,
      });
      setInventory((prev) =>
        prev.map((item) => (item.id === wasteTarget.id ? updated : item)),
      );
      toast.success("Waste recorded");
      setWasteTarget(null);
      setWasteQty("");
      setWasteNotes("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to record waste"));
    }
  };

  const handleSelectItem = async (item: InventoryItem) => {
    if (selectedItem?.id === item.id) {
      setSelectedItem(null);
      setTransactions([]);
      setTransactionsError(null);
      return;
    }

    setSelectedItem(item);
    setTransactions([]);
    setTransactionsError(null);
    setTransactionsLoading(true);
    try {
      const data = await listIngredientTransactions(item.id);
      setTransactions(data ?? []);
    } catch (error) {
      setTransactions([]);
      setTransactionsError(getErrorMessage(error, "Unable to load transactions"));
    } finally {
      setTransactionsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Ingredient inventory</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Track ingredient stock levels. <Link className="font-medium text-primary" to="/admin/product-stock">View product stock</Link>
          </p>
        </div>
        {showArchived ? (
          <button
            type="button"
            onClick={() => setShowArchived(false)}
            className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted/30"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to inventory
          </button>
        ) : (
          <button
            onClick={openCreate}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
          >
            <Plus className="h-5 w-5" />
            Add Ingredient
          </button>
        )}
      </div>

      {lowStockItems.length > 0 && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 text-warning" />
            <div>
              <h4 className="text-warning">Low Stock Alert</h4>
              <p className="mt-1 text-sm text-warning/90">
                {lowStockItems.length} item{lowStockItems.length > 1 ? "s" : ""} below minimum stock
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {lowStockItems.map((item) => (
                  <span
                    key={item.id}
                    className="rounded bg-warning/20 px-2 py-1 text-xs text-warning"
                  >
                    {item.name} ({formatIngredientQuantity(item.current_stock, item.unit)})
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : inventory.length === 0 ? (
        <EmptyState
          title={showArchived ? "No archived ingredients" : "No inventory items"}
          description={
            showArchived
              ? "Archived ingredients will appear here."
              : "Add ingredients to track stock levels."
          }
          action={!showArchived ? (
            <button
              onClick={openCreate}
              className="mt-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
            >
              Add Ingredient
            </button>
          ) : undefined}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border bg-muted/20 px-4 py-3">
            <div className="flex flex-wrap gap-3">
              <input
                className="min-w-[220px] flex-1 rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
                placeholder="Search ingredients"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
              <select
                className="h-9 rounded-lg border border-border bg-input-background px-3 text-sm hover:bg-muted/30"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as "ALL" | "LOW" | "GOOD")
                }
              >
                <option value="ALL">All status</option>
                <option value="LOW">Low stock</option>
                <option value="GOOD">Good</option>
              </select>
              {!showArchived && <button
                type="button"
                onClick={() => setShowArchived(true)}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-muted/30"
              >
                Archived ingredients
              </button>}
            </div>
          </div>
          <table className="w-full">
            <thead className="bg-muted/30">
              <tr>
                <th className="py-4 px-4 text-left text-sm">Ingredient</th>
                <th className="py-4 px-4 text-left text-sm">Current Stock</th>
                <th className="py-4 px-4 text-left text-sm">Min Stock</th>
                <th className="py-4 px-4 text-left text-sm">Status</th>
                <th className="py-4 px-4 text-left text-sm">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedInventory.map((item) => {
                const isLowStock = item.current_stock < item.minimum_stock;
                const stockPercent =
                  item.minimum_stock > 0
                    ? Math.min(100, (item.current_stock / item.minimum_stock) * 100)
                    : 100;
                const isSelected = selectedItem?.id === item.id;
                const latestRestock = transactions.find(
                  (entry) => entry.type === "RESTOCK",
                );
                const latestUsed = transactions.find(
                  (entry) => entry.type === "USED",
                );
                const latestWaste = transactions.find(
                  (entry) => entry.type === "WASTE",
                );

                return (
                  <Fragment key={item.id}>
                    <tr
                      className="border-b border-border last:border-0 hover:bg-muted/20"
                      onClick={() => handleSelectItem(item)}
                    >
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2">
                          <Package className="h-4 w-4 text-muted-foreground" />
                          <div>
                            <p className="text-sm">{item.name}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-4 text-sm">
                        {formatIngredientQuantity(item.current_stock, item.unit)}
                      </td>
                      <td className="py-4 px-4 text-sm text-muted-foreground">
                        {formatIngredientQuantity(item.minimum_stock, item.unit)}
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full ${
                                isLowStock ? "bg-warning" : "bg-success"
                              }`}
                              style={{ width: `${stockPercent}%` }}
                            />
                          </div>
                          <span
                            className={`text-xs ${
                              isLowStock ? "text-warning" : "text-success"
                            }`}
                          >
                            {isLowStock ? "Low" : "Good"}
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2">       
                          <div className="flex flex-wrap gap-3">
                          {!showArchived && <button
                            onClick={(event) => {
                              event.stopPropagation();
                              setRestockTarget(item);
                              setRestockQty("");
                              setRestockCost("");
                              setRestockNotes("");
                            }}
                            className="rounded-lg bg-success/10 px-3 py-1 text-xs text-success hover:bg-success/20"
                          >
                            Restock
                          </button>}
                          {!showArchived && <button
                            onClick={(event) => {
                              event.stopPropagation();
                              setUseTarget(item);
                              setUseQty("");
                              setUseNotes("");
                            }}
                            className="rounded-lg bg-primary/10 px-3 py-1 text-xs text-primary hover:bg-primary/20"
                          >
                            Use
                          </button>}
                          {!showArchived && <button
                            onClick={(event) => {
                              event.stopPropagation();
                              setWasteTarget(item);
                              setWasteQty("");
                              setWasteNotes("");
                            }}
                            className="rounded-lg bg-warning/10 px-3 py-1 text-xs text-warning hover:bg-warning/20"
                          >
                            Waste
                          </button>}
                          {!showArchived && <button
                            onClick={(event) => {
                              event.stopPropagation();
                              setConfirmDelete(item);
                            }}
                            className="rounded-lg bg-destructive/10 px-3 py-1 text-xs text-destructive hover:bg-destructive/20"
                          >
                            <Trash2 className="inline h-3 w-3" />
                          </button>}
                          {!showArchived && <button
                            onClick={(event) => {
                              event.stopPropagation();
                              openEdit(item);
                            }}
                            className="rounded-lg bg-primary/10 px-3 py-1 text-xs text-primary hover:bg-primary/20"
                          >
                            <Edit className="inline h-3 w-3" />
                          </button>}
                          {showArchived && (
                            <button
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleRestore(item);
                              }}
                              className="rounded-lg bg-success/10 px-3 py-1 text-xs text-success hover:bg-success/20"
                            >
                              <RotateCcw className="mr-1 inline h-3 w-3" />
                              Restore
                            </button>
                          )}
                        </div>
                        </div>
                      </td>
                    </tr>
                    {isSelected && (
                      <tr className="border-b border-border last:border-0">
                        <td colSpan={5} className="bg-muted/20 px-4 py-4">
                          {transactionsLoading ? (
                            <p className="text-sm text-muted-foreground">
                              Loading last restock and waste data...
                            </p>
                          ) : transactionsError ? (
                            <p className="text-sm text-destructive">{transactionsError}</p>
                          ) : (
                            <div className="grid gap-4 md:grid-cols-2">
                              <div className="rounded-lg border border-border bg-card px-4 py-3">
                                <p className="text-xs uppercase text-muted-foreground">
                                  Last Restock
                                </p>
                                {latestRestock ? (
                                  <div className="mt-2 space-y-1 text-sm">
                                    <p>
                                      Quantity:{" "}
                                      {formatIngredientQuantity(latestRestock.quantity, item.unit)}
                                    </p>
                                    <p>
                                      Date: {formatTransactionDate(latestRestock.created_at)}
                                    </p>
                                    {latestRestock.notes && (
                                      <p className="text-muted-foreground">
                                        Notes: {latestRestock.notes}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <p className="mt-2 text-sm text-muted-foreground">
                                    No restock records yet.
                                  </p>
                                )}
                              </div>
                              <div className="rounded-lg border border-border bg-card px-4 py-3">
                                <p className="text-xs uppercase text-muted-foreground">
                                  Last Used
                                </p>
                                {latestUsed ? (
                                  <div className="mt-2 space-y-1 text-sm">
                                    <p>
                                      Quantity:{" "}
                                      {formatIngredientQuantity(latestUsed.quantity, item.unit)}
                                    </p>
                                    <p>
                                      Date: {formatTransactionDate(latestUsed.created_at)}
                                    </p>
                                    {latestUsed.notes && (
                                      <p className="text-muted-foreground">
                                        Notes: {latestUsed.notes}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <p className="mt-2 text-sm text-muted-foreground">
                                    No usage records yet.
                                  </p>
                                )}
                              </div>
                              <div className="rounded-lg border border-border bg-card px-4 py-3">
                                <p className="text-xs uppercase text-muted-foreground">
                                  Last Waste
                                </p>
                                {latestWaste ? (
                                  <div className="mt-2 space-y-1 text-sm">
                                    <p>
                                      Quantity:{" "}
                                      {formatIngredientQuantity(latestWaste.quantity, item.unit)}
                                    </p>
                                    <p>
                                      Date: {formatTransactionDate(latestWaste.created_at)}
                                    </p>
                                    {latestWaste.notes && (
                                      <p className="text-muted-foreground">
                                        Notes: {latestWaste.notes}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <p className="mt-2 text-sm text-muted-foreground">
                                    No waste records yet.
                                  </p>
                                )}
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              Showing {filteredInventory.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}-
              {Math.min(currentPage * PAGE_SIZE, filteredInventory.length)} of{" "}
              {filteredInventory.length}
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
              {pageNumbers.map((page) => (
                <button
                  key={page}
                  type="button"
                  onClick={() => setCurrentPage(page)}
                  className={`h-8 min-w-8 rounded-lg border px-2 ${
                    page === currentPage
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border hover:bg-muted/30"
                  }`}
                >
                  {page}
                </button>
              ))}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
          <div className="relative w-full max-w-md rounded-xl border border-border bg-card p-6">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-muted/90 text-muted-foreground transition hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            <h3 className="mb-4">
              {editingItem ? "Edit Ingredient" : "Add Ingredient"}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="text-sm">Name</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.name}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      name: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor="ingredient-unit" className="text-sm">Unit</label>
                  <div ref={unitDropdownRef} className="relative mt-1">
                    <input
                      id="ingredient-unit"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-controls="ingredient-unit-options"
                      aria-expanded={unitDropdownOpen}
                      className="w-full rounded-lg border border-border bg-input-background px-3 py-2 pr-10 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                      placeholder="Select or type custom unit"
                      value={formValues.unit}
                      onFocus={() => setUnitDropdownOpen(true)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") setUnitDropdownOpen(false);
                      }}
                      onChange={(event) => {
                        setFormValues((prev) => ({
                          ...prev,
                          unit: event.target.value,
                        }));
                        setUnitDropdownOpen(true);
                      }}
                    />
                    <ChevronDown
                      aria-hidden="true"
                      className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground transition-transform ${
                        unitDropdownOpen ? "rotate-180 text-primary" : ""
                      }`}
                    />
                    {unitDropdownOpen && (
                      <div
                        id="ingredient-unit-options"
                        role="listbox"
                        className="absolute left-0 right-0 top-full z-20 mt-2 max-h-64 overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-xl"
                      >
                        {filteredUnitOptions.length > 0 ? (
                          filteredUnitOptions.map((unit) => {
                            const isSelected = formValues.unit.trim() === unit;
                            return (
                              <button
                                key={unit}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-muted/50 focus:bg-muted/50 focus:outline-none"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => {
                                  setFormValues((prev) => ({ ...prev, unit }));
                                  setUnitDropdownOpen(false);
                                }}
                              >
                                <span className="min-w-0 truncate text-sm text-foreground">
                                  {getIngredientUnitLabel(unit)}
                                </span>
                                <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                                  <span className="rounded-md bg-muted px-2 py-1 font-mono">{unit}</span>
                                  {isSelected && <Check aria-hidden="true" className="h-4 w-4 text-primary" />}
                                </span>
                              </button>
                            );
                          })
                        ) : (
                          <p className="px-3 py-3 text-sm text-muted-foreground">
                            No matching units. Press Save to use “{formValues.unit}”.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  {unitChangedWhileEditing && (
                    <div className="mt-2 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                      <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>လိုအပ်ပါက စတော့ပမာဏ(minimum stock)ကို ကိုယ်တိုင်ပြင်ဆင်ပေးရပါမည်။</span>
                    </div>
                  )}
                </div>
                {!editingItem && (
                  <div>
                    <label className="text-sm">Current Stock</label>
                    <input
                      type="number"
                      className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                      value={formValues.current_stock}
                      onChange={(event) =>
                        setFormValues((prev) => ({
                          ...prev,
                          current_stock: event.target.value,
                        }))
                      }
                    />
                  </div>
                )}
                <div>
                  <label className="text-sm">Minimum Stock</label>
                  <input
                    type="number"
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                    value={formValues.minimum_stock}
                    onChange={(event) =>
                      setFormValues((prev) => ({
                        ...prev,
                        minimum_stock: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>
              {!editingItem && (
                <div className="mt-2">
                  <label className="text-sm">Initial Cost ({CURRENCY_CODE})</label>
                  <input
                    type="number"
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                    value={formValues.initial_cost}
                    onChange={(event) =>
                      setFormValues((prev) => ({ ...prev, initial_cost: event.target.value }))
                    }
                  />
                </div>
              )}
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

      {restockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
          <div className="relative w-full max-w-sm rounded-xl border border-border bg-card p-6">
            <button
              type="button"
              onClick={() => setRestockTarget(null)}
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-muted/90 text-muted-foreground transition hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            <h3 className="mb-4">Restock {restockTarget.name}</h3>
            <div className="space-y-3">
              <div>
                <label className="text-sm">Quantity</label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={restockQty}
                  onChange={(event) => setRestockQty(event.target.value)}
                />
              </div>
              <div>
                <label className="text-sm">Cost ({CURRENCY_CODE})</label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={restockCost}
                  onChange={(event) => setRestockCost(event.target.value)}
                />
              </div>
              <div>
                <label className="text-sm">Notes (optional)</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={restockNotes}
                  onChange={(event) => setRestockNotes(event.target.value)}
                />
              </div>
            </div>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="flex-1 rounded-lg bg-muted px-4 py-2 text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRestock}
                className="flex-1 rounded-lg bg-success px-4 py-2 text-success-foreground"
              >
                Restock
              </button>
            </div>
          </div>
        </div>
      )}

      {useTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
          <div className="relative w-full max-w-sm rounded-xl border border-border bg-card p-6">
            <button
              type="button"
              onClick={() => setUseTarget(null)}
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-muted/90 text-muted-foreground transition hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            <h3 className="mb-4">Record usage for {useTarget.name}</h3>
            <div className="space-y-3">
              <div>
                <label className="text-sm">Quantity</label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={useQty}
                  onChange={(event) => setUseQty(event.target.value)}
                />
              </div>
              <div>
                <label className="text-sm">Notes (optional)</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={useNotes}
                  onChange={(event) => setUseNotes(event.target.value)}
                />
              </div>
            </div>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setUseTarget(null)}
                className="flex-1 rounded-lg bg-muted px-4 py-2 text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUse}
                className="flex-1 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
              >
                Record Usage
              </button>
            </div>
          </div>
        </div>
      )}

      {wasteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
          <div className="relative w-full max-w-sm rounded-xl border border-border bg-card p-6">
            <button
              type="button"
              onClick={() => setWasteTarget(null)}
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-muted/90 text-muted-foreground transition hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            <h3 className="mb-4">Record waste for {wasteTarget.name}</h3>
            <div className="space-y-3">
              <div>
                <label className="text-sm">Quantity</label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={wasteQty}
                  onChange={(event) => setWasteQty(event.target.value)}
                />
              </div>
              <div>
                <label className="text-sm">Notes (optional)</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={wasteNotes}
                  onChange={(event) => setWasteNotes(event.target.value)}
                />
              </div>
            </div>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setWasteTarget(null)}
                className="flex-1 rounded-lg bg-muted px-4 py-2 text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleWaste}
                className="flex-1 rounded-lg bg-warning px-4 py-2 text-warning-foreground"
              >
                Record Waste
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Remove ingredient?"
        description="Unused ingredients are deleted permanently. Ingredients with history are archived and can be restored. Stock must be zero and the ingredient cannot belong to a recipe."
        confirmText="Remove"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
