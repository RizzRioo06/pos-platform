import { Layers, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  listInventoryBatchUsages,
  listInventoryBatches,
} from "../../../api/inventoryApi";
import type { InventoryBatch, InventoryBatchUsage } from "../../../types/domain";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { formatCurrency, formatDate } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

type FifoViewMode = "fifo" | "daily";

const PAGE_SIZE = 10;

const TablePagination = ({
  currentPage,
  totalItems,
  onPageChange,
}: {
  currentPage: number;
  totalItems: number;
  onPageChange: (page: number) => void;
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const firstItem = totalItems === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const lastItem = Math.min(currentPage * PAGE_SIZE, totalItems);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
      <span className="text-muted-foreground">
        Showing {firstItem}-{lastItem} of {totalItems}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage === 1}
          className="rounded-lg border border-border px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Previous
        </button>
        {Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => (
          <button
            key={page}
            type="button"
            onClick={() => onPageChange(page)}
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
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          disabled={currentPage === totalPages}
          className="rounded-lg border border-border px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
};

const getTodayDateValue = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getDateValue = (value: string | Date | null | undefined) => {
  if (!value) return "";
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getIngredientUnit = (usageOrBatch: InventoryBatchUsage | InventoryBatch) => {
  if ("inventoryBatch" in usageOrBatch) {
    return (usageOrBatch.inventoryBatch?.ingredient as { unit?: string } | undefined)?.unit ?? "";
  }
  const batch = usageOrBatch as InventoryBatch;
  return (batch.ingredient as { unit?: string } | undefined)?.unit ?? "";
};

const formatQuantity = (
  quantity: number | string | undefined | null,
  unit?: string,
) => {
  const qty = Number(quantity) || 0;
  const normalizedUnit = (unit || "").toLowerCase();

  if (normalizedUnit === "g") {
    if (Math.abs(qty) >= 1000) {
      return `${(qty / 1000).toFixed(2).replace(/\.00$/, "")} kg`;
    }
    return `${qty} g`;
  }

  if (normalizedUnit === "kg") {
    if (Math.abs(qty) < 1) {
      return `${(qty * 1000).toFixed(0)} g`;
    }
    return `${qty} kg`;
  }

  if (!unit) return String(qty);
  return `${qty} ${unit}`;
};

export function InventoryFifoPage() {
  const [batches, setBatches] = useState<InventoryBatch[]>([]);
  const [usages, setUsages] = useState<InventoryBatchUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<FifoViewMode>("fifo");
  const [selectedDate, setSelectedDate] = useState(getTodayDateValue());
  const [batchPage, setBatchPage] = useState(1);
  const [usagePage, setUsagePage] = useState(1);
  const [dailyUsagePage, setDailyUsagePage] = useState(1);

  const loadData = async () => {
    setLoading(true);
    try {
      const [batchData, usageData] = await Promise.all([
        listInventoryBatches(),
        listInventoryBatchUsages(),
      ]);
      setBatches(batchData ?? []);
      setUsages(usageData ?? []);
    } catch (error) {
      setBatches([]);
      setUsages([]);
      toast.error(getErrorMessage(error, "Unable to load FIFO data"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const filteredBatches = useMemo(() => {
    if (!normalizedQuery) return batches;
    return batches.filter((batch) => {
      const name = batch.ingredient?.name ?? "";
      return name.toLowerCase().includes(normalizedQuery);
    });
  }, [batches, normalizedQuery]);

  const filteredUsages = useMemo(() => {
    if (!normalizedQuery) return usages;
    return usages.filter((usage) => {
      const name = usage.inventoryBatch?.ingredient?.name ?? "";
      return name.toLowerCase().includes(normalizedQuery);
    });
  }, [usages, normalizedQuery]);

  const dailyFilteredUsages = useMemo(() => {
    if (!selectedDate) return filteredUsages;
    return filteredUsages.filter((usage) => getDateValue(usage.created_at) === selectedDate);
  }, [filteredUsages, selectedDate]);

  const dailyUsageRows = useMemo(() => {
    const grouped = new Map<
      string,
      {
        ingredientName: string;
        quantity: number;
        totalCost: number;
        unit: string;
      }
    >();

    for (const usage of dailyFilteredUsages) {
      const ingredientName = usage.inventoryBatch?.ingredient?.name ?? "-";
      const unit = getIngredientUnit(usage);
      const existing = grouped.get(ingredientName) ?? {
        ingredientName,
        quantity: 0,
        totalCost: 0,
        unit,
      };

      existing.quantity += Number(usage.quantity) || 0;
      existing.totalCost += Number(usage.total_cost) || 0;
      if (!existing.unit && unit) existing.unit = unit;
      grouped.set(ingredientName, existing);
    }

    return Array.from(grouped.values())
      .map((entry) => ({
        ingredientName: entry.ingredientName,
        quantity: entry.quantity,
        totalCost: entry.totalCost,
        unit: entry.unit,
        unitCost: entry.quantity > 0 ? entry.totalCost / entry.quantity : 0,
      }))
      .sort((a, b) => a.ingredientName.localeCompare(b.ingredientName));
  }, [dailyFilteredUsages]);

  const dailyUsageSummary = useMemo(
    () => ({
      ingredientCount: dailyUsageRows.length,
      totalCost: dailyUsageRows.reduce((sum, row) => sum + row.totalCost, 0),
    }),
    [dailyUsageRows],
  );

  const paginatedBatches = useMemo(() => {
    const startIndex = (batchPage - 1) * PAGE_SIZE;
    return filteredBatches.slice(startIndex, startIndex + PAGE_SIZE);
  }, [batchPage, filteredBatches]);

  const paginatedUsages = useMemo(() => {
    const startIndex = (usagePage - 1) * PAGE_SIZE;
    return filteredUsages.slice(startIndex, startIndex + PAGE_SIZE);
  }, [filteredUsages, usagePage]);

  const paginatedDailyUsage = useMemo(() => {
    const startIndex = (dailyUsagePage - 1) * PAGE_SIZE;
    return dailyUsageRows.slice(startIndex, startIndex + PAGE_SIZE);
  }, [dailyUsagePage, dailyUsageRows]);

  useEffect(() => {
    setBatchPage(1);
    setUsagePage(1);
  }, [normalizedQuery]);

  useEffect(() => {
    setDailyUsagePage(1);
  }, [normalizedQuery, selectedDate]);

  useEffect(() => {
    setBatchPage((page) => Math.min(page, Math.max(1, Math.ceil(filteredBatches.length / PAGE_SIZE))));
  }, [filteredBatches.length]);

  useEffect(() => {
    setUsagePage((page) => Math.min(page, Math.max(1, Math.ceil(filteredUsages.length / PAGE_SIZE))));
  }, [filteredUsages.length]);

  useEffect(() => {
    setDailyUsagePage((page) => Math.min(page, Math.max(1, Math.ceil(dailyUsageRows.length / PAGE_SIZE))));
  }, [dailyUsageRows.length]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Inventory FIFO</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Review batch layers and FIFO usage history
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted/30"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <label className="text-xs uppercase text-muted-foreground">Search</label>
          <input
            className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
            placeholder="Search ingredient"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Layers className="h-5 w-5 text-muted-foreground" />
          <h3>Inventory Batches</h3>
        </div>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : filteredBatches.length === 0 ? (
          <EmptyState
            title="No inventory batches"
            description="Restock ingredients to create FIFO batches."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
            <table className="w-full">
              <thead className="bg-muted/30">
                <tr>
                  <th className="py-4 px-4 text-left text-sm">Ingredient</th>
                  <th className="py-4 px-4 text-left text-sm">Batch ID</th>
                  <th className="py-4 px-4 text-left text-sm">Purchased</th>
                  <th className="py-4 px-4 text-left text-sm">Original</th>
                  <th className="py-4 px-4 text-left text-sm">Remaining</th>
                  <th className="py-4 px-4 text-left text-sm">Unit Cost</th>
                  <th className="py-4 px-4 text-left text-sm">Total Cost</th>
                </tr>
              </thead>
              <tbody>
                {paginatedBatches.map((batch) => (
                  <tr key={batch.id} className="border-b border-border last:border-0">
                    <td className="py-4 px-4 text-sm">
                      {batch.ingredient?.name ?? "-"}
                    </td>
                    <td className="py-4 px-4 text-sm">#{batch.id}</td>
                    <td className="py-4 px-4 text-sm">
                      {formatDate(batch.purchased_at)}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {formatQuantity(batch.original_quantity, getIngredientUnit(batch))}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {formatQuantity(batch.remaining_quantity, getIngredientUnit(batch))}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {formatCurrency(batch.unit_cost)}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {formatCurrency(batch.total_cost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination
              currentPage={batchPage}
              totalItems={filteredBatches.length}
              onPageChange={setBatchPage}
            />
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode("fifo")}
            className={`rounded-full border px-4 py-2 text-sm transition ${
              viewMode === "fifo"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background hover:bg-muted/30"
            }`}
          >
            FIFO Usage Lines
          </button>
          <button
            type="button"
            onClick={() => setViewMode("daily")}
            className={`rounded-full border px-4 py-2 text-sm transition ${
              viewMode === "daily"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background hover:bg-muted/30"
            }`}
          >
            Daily Usage
          </button>
          {viewMode === "daily" && (
            <div className="ml-0 min-w-[180px] sm:ml-2">
              <label className="text-xs uppercase text-muted-foreground">Date</label>
              <input
                type="date"
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Layers className="h-5 w-5 text-muted-foreground" />
          <h3>{viewMode === "fifo" ? "FIFO Usage Lines" : `Daily Usage for ${selectedDate}`}</h3>
        </div>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : viewMode === "fifo" ? (
          filteredUsages.length === 0 ? (
            <EmptyState
              title="No FIFO usage yet"
              description="Record a usage or waste to create FIFO usage lines."
            />
          ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
            <table className="w-full">
              <thead className="bg-muted/30">
                <tr>
                  <th className="py-4 px-4 text-left text-sm">Ingredient</th>
                  <th className="py-4 px-4 text-left text-sm">Batch ID</th>
                  <th className="py-4 px-4 text-left text-sm">Transaction</th>
                  <th className="py-4 px-4 text-left text-sm">Type</th>
                  <th className="py-4 px-4 text-left text-sm">Quantity</th>
                  <th className="py-4 px-4 text-left text-sm">Unit Cost</th>
                  <th className="py-4 px-4 text-left text-sm">Total Cost</th>
                  <th className="py-4 px-4 text-left text-sm">Date</th>
                </tr>
              </thead>
              <tbody>
                {paginatedUsages.map((usage) => (
                  <tr key={usage.id} className="border-b border-border last:border-0">
                    <td className="py-4 px-4 text-sm">
                      {usage.inventoryBatch?.ingredient?.name ?? "-"}
                    </td>
                    <td className="py-4 px-4 text-sm">#{usage.inventory_batch_id}</td>
                    <td className="py-4 px-4 text-sm">
                      #{usage.inventory_transaction_id}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {usage.inventoryTransaction?.type ?? "-"}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {formatQuantity(usage.quantity, getIngredientUnit(usage))}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {formatCurrency(usage.unit_cost)}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {formatCurrency(usage.total_cost)}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      {formatDate(usage.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination
              currentPage={usagePage}
              totalItems={filteredUsages.length}
              onPageChange={setUsagePage}
            />
          </div>
          )
        ) : dailyUsageRows.length === 0 ? (
          <EmptyState
            title="No inventory usage for this date"
            description={`No usages recorded on ${selectedDate}. Select a different date or record a usage.`}
          />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
                <p className="text-xs uppercase text-muted-foreground">Ingredients</p>
                <p className="mt-2 text-2xl font-semibold">{dailyUsageSummary.ingredientCount}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
                <p className="text-xs uppercase text-muted-foreground">Total Cost</p>
                <p className="mt-2 text-2xl font-semibold">
                  {formatCurrency(dailyUsageSummary.totalCost)}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
              <table className="w-full">
                <thead className="bg-muted/30">
                  <tr>
                    <th className="py-4 px-4 text-left text-sm">Ingredient</th>
                    <th className="py-4 px-4 text-left text-sm">Total Quantity</th>
                    <th className="py-4 px-4 text-left text-sm">Average Unit Cost</th>
                    <th className="py-4 px-4 text-left text-sm">Total Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedDailyUsage.map((row) => (
                    <tr key={row.ingredientName} className="border-b border-border last:border-0">
                      <td className="py-4 px-4 text-sm">{row.ingredientName}</td>
                      <td className="py-4 px-4 text-sm">
                        {formatQuantity(row.quantity, row.unit)}
                      </td>
                      <td className="py-4 px-4 text-sm">
                        {formatCurrency(row.unitCost)}
                      </td>
                      <td className="py-4 px-4 text-sm">
                        {formatCurrency(row.totalCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TablePagination
                currentPage={dailyUsagePage}
                totalItems={dailyUsageRows.length}
                onPageChange={setDailyUsagePage}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
