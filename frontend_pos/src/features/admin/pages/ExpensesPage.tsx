import { DollarSign, Plus, TrendingDown, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  createExpense,
  correctInventoryExpense,
  deleteExpense,
  listExpenses,
  updateExpense,
} from "../../../api/expenseApi";
import type { Expense } from "../../../types/domain";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { shopDate, formatSelectedDate } from "../lib/shopDay";
import { useStaffWorkflow } from "../layout/staffWorkflow";
import { CURRENCY_CODE, formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

interface ExpenseFormValues {
  title: string;
  amount: string;
  notes: string;
  expense_date: string;
  quantity: string;
}

const PAGE_SIZE = 10;

export function ExpensesPage() {
  const { timeZone } = useStaffWorkflow();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  useEffect(() => {
    document.body.style.overflow = showForm ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [showForm]);

  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Expense | null>(null);
  const [filterType, setFilterType] = useState<"ALL" | "INVENTORY" | "OTHER">("ALL");
  const [filterDate, setFilterDate] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [formValues, setFormValues] = useState<ExpenseFormValues>({
    title: "",
    amount: "",
    notes: "",
    expense_date: timeZone ? shopDate(new Date(), timeZone) : "",
    quantity: "",
  });

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listExpenses({
        type: filterType === "ALL" ? undefined : filterType,
        date: filterDate || undefined,
      });
      setExpenses(data ?? []);
    } catch (error) {
      setExpenses([]);
      toast.error(getErrorMessage(error, "Unable to load expenses"));
    } finally {
      setLoading(false);
    }
  }, [filterDate, filterType]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const totalExpenses = useMemo(
    () => expenses.reduce((sum, exp) => sum + exp.amount, 0),
    [expenses],
  );

  const filteredExpenses = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return expenses;
    return expenses.filter((expense) => {
      const description =
        expense.type === "INVENTORY"
          ? expense.ingredient?.name || expense.title
          : expense.title;
      return description.toLowerCase().includes(query);
    });
  }, [expenses, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / PAGE_SIZE));
  const paginatedExpenses = useMemo(() => {
    const startIndex = (currentPage - 1) * PAGE_SIZE;
    return filteredExpenses.slice(startIndex, startIndex + PAGE_SIZE);
  }, [currentPage, filteredExpenses]);
  const pageNumbers = useMemo(
    () => Array.from({ length: totalPages }, (_, index) => index + 1),
    [totalPages],
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [filterType, filterDate, searchTerm]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const openCreate = () => {
    setEditingExpense(null);
    setFormValues({
      title: "",
      amount: "",
      notes: "",
      expense_date: timeZone ? shopDate(new Date(), timeZone) : "",
      quantity: "",
    });
    setShowForm(true);
  };

  const openEdit = (expense: Expense) => {
    setEditingExpense(expense);
    setFormValues({
      title: expense.title,
      amount: expense.amount.toString(),
      notes: expense.notes ?? "",
      expense_date: expense.accountingDay ?? expense.expense_date.split("T")[0],
      quantity: expense.inventory_transaction?.quantity.toString() ?? "",
    });
    setShowForm(true);
  };

  const handleSave = async () => {
    const isInventoryCorrection = editingExpense?.type === "INVENTORY";
    if (!formValues.title.trim()) {
      toast.error("Description is required");
      return;
    }
    if (!formValues.amount || Number(formValues.amount) <= 0) {
      toast.error("Amount must be greater than 0");
      return;
    }
    if (isInventoryCorrection && (!formValues.quantity || Number(formValues.quantity) <= 0)) {
      toast.error("Quantity must be greater than 0");
      return;
    }

    const payload = {
      title: formValues.title,
      amount: Number(formValues.amount),
      notes: formValues.notes,
      expense_date: formValues.expense_date,
      type: "OTHER" as const,
    };

    try {
      if (editingExpense) {
        const updated = isInventoryCorrection
          ? await correctInventoryExpense(editingExpense.id, {
              quantity: Number(formValues.quantity),
              amount: Number(formValues.amount),
              notes: formValues.notes,
              expense_date: formValues.expense_date,
            })
          : await updateExpense(editingExpense.id, payload);
        setExpenses((prev) =>
          prev.map((item) => (item.id === editingExpense.id ? updated : item)),
        );
        toast.success("Expense updated");
      } else {
        const created = await createExpense(payload);
        setExpenses((prev) => [created, ...prev]);
        toast.success("Expense added");
      }
      setShowForm(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save expense"));
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      await deleteExpense(confirmDelete.id);
      setExpenses((prev) => prev.filter((item) => item.id !== confirmDelete.id));
      toast.success("Expense deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete expense"));
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Expense Tracking</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Monitor and manage daily expenses
          </p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
        >
          <Plus className="h-5 w-5" />
          Add Expense
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="gap-2 flex items-center">
          <label className="text-xs uppercase text-muted-foreground">Type</label>
          <select
            className="mt-1 w-40 rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
            value={filterType}
            onChange={(event) =>
              setFilterType(event.target.value as "ALL" | "INVENTORY" | "OTHER")
            }
          >
            <option value="ALL">All</option>
            <option value="INVENTORY">Inventory</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
        <div className="gap-2 flex items-center">
          <label className="text-xs uppercase text-muted-foreground">Date</label>
          <input
            type="date"
            className="mt-1 w-44 rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
            value={filterDate}
            onChange={(event) => setFilterDate(event.target.value)}
          />
        </div>
        <div className="flex-1 min-w-[220px]">
          <label className="text-xs uppercase text-muted-foreground">Search</label>
          <input
            className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
            placeholder="Search description"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
        </div>
        <button
          type="button"
          className="h-9 rounded-lg border border-border px-3 text-sm hover:bg-muted/30"
          onClick={() => {
            setFilterType("ALL");
            setFilterDate("");
            setSearchTerm("");
          }}
        >
          Reset
        </button>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Total Expenses</p>
                <h3 className="mt-2">{formatCurrency(totalExpenses)}</h3>
                <p className="mt-1 text-xs text-muted-foreground">All time</p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
                <DollarSign className="h-6 w-6 text-destructive" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">This Month</p>
                <h3 className="mt-2">{formatCurrency(totalExpenses)}</h3>
                <p className="mt-1 flex items-center gap-1 text-xs text-warning">
                  <TrendingDown className="h-3 w-3" />
                  May 2026
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-warning/10">
                <DollarSign className="h-6 w-6 text-warning" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Average Daily</p>
                <h3 className="mt-2">
                  {formatCurrency(expenses.length ? totalExpenses / expenses.length : 0)}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">Estimated</p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary/30">
                <DollarSign className="h-6 w-6 text-secondary" />
              </div>
            </div>
          </div>
        </div>
      )}

      {filteredExpenses.length === 0 && !loading ? (
        <EmptyState
          title="No expenses recorded"
          description="Add expenses to track your costs."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
          <table className="w-full">
            <thead className="border-b border-border">
              <tr>
                <th className="py-3 px-4 text-left text-sm text-muted-foreground">Date</th>
                <th className="py-3 px-4 text-left text-sm text-muted-foreground">Description</th>
                <th className="py-3 px-4 text-left text-sm text-muted-foreground">Type</th>
                <th className="py-3 px-4 text-left text-sm text-muted-foreground">Notes</th>
                <th className="py-3 px-4 text-right text-sm text-muted-foreground">Amount</th>
                <th className="py-3 px-4 text-right text-sm text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedExpenses.map((expense) => {
                const isInventory = expense.type === "INVENTORY";
                const isLinkedRestock = Boolean(
                  expense.inventory_transaction_id && expense.inventory_batch_id,
                );
                const description = isInventory
                  ? expense.ingredient?.name || expense.title
                  : expense.title;
                return (
                  <tr
                    key={expense.id}
                    className="border-b border-border last:border-0 hover:bg-muted/20"
                  >
                    <td className="py-3 px-4 text-sm text-muted-foreground">
                      {formatSelectedDate(expense.accountingDay ?? expense.expense_date.slice(0,10))}
                    </td>
                    <td className="py-3 px-4 text-sm">{description}</td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={`rounded-full px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                          isInventory
                            ? "bg-success/10 text-success"
                            : "bg-primary/10 text-primary"
                        }`}
                      >
                        {expense.type}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-sm text-muted-foreground">
                      {expense.notes || "-"}
                    </td>
                    <td className="py-3 px-4 text-right text-sm text-destructive">
                      -{formatCurrency(expense.amount)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => openEdit(expense)}
                          className="rounded-lg bg-primary/10 px-3 py-1 text-xs text-primary"
                          disabled={isInventory && !isLinkedRestock}
                        >
                          {isInventory ? (isLinkedRestock ? "Correct" : "Auto") : "Edit"}
                        </button>
                        <button
                          onClick={() => setConfirmDelete(expense)}
                          className="rounded-lg bg-destructive/10 px-3 py-1 text-xs text-destructive"
                          disabled={isInventory && !isLinkedRestock}
                        >
                          <Trash2 className="inline h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              Showing {filteredExpenses.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}-
              {Math.min(currentPage * PAGE_SIZE, filteredExpenses.length)} of{" "}
              {filteredExpenses.length}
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
              {editingExpense?.type === "INVENTORY"
                ? "Correct Restock"
                : editingExpense
                  ? "Edit Expense"
                  : "Add Expense"}
            </h3>
            {!editingExpense && (
              <p className="mb-4 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                Only OTHER expenses can be created manually. Inventory purchases are created from restocks.
              </p>
            )}
            <div className="space-y-3">
              <div>
                <label className="text-sm">Description</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.title}
                  disabled={editingExpense?.type === "INVENTORY"}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      title: event.target.value,
                    }))
                  }
                />
              </div>
              {editingExpense?.type === "INVENTORY" && (
                <div>
                  <label className="text-sm">Restock quantity</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                    value={formValues.quantity}
                    onChange={(event) =>
                      setFormValues((prev) => ({ ...prev, quantity: event.target.value }))
                    }
                  />
                </div>
              )}
              <div>
                <label className="text-sm">Amount ({CURRENCY_CODE})</label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.amount}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      amount: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-sm">Date</label>
                <input
                  type="date"
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.expense_date}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      expense_date: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-sm">Notes</label>
                <textarea
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.notes}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      notes: event.target.value,
                    }))
                  }
                />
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
        open={!!confirmDelete}
        title={confirmDelete?.type === "INVENTORY" ? "Reverse restock?" : "Delete expense?"}
        description={
          confirmDelete?.type === "INVENTORY"
            ? "This removes the unused restock quantity, FIFO batch, inventory transaction, and expense together."
            : "This action cannot be undone."
        }
        confirmText={confirmDelete?.type === "INVENTORY" ? "Reverse" : "Delete"}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
