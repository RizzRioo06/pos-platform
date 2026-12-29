import { useAuthStore } from "../../../stores/authStore";
import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import toast from "react-hot-toast";
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from "../../../api/categoryApi";
import type { Category } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";

const sortCategories = (items: Category[]) =>
  [...items].sort((a, b) => {
    const orderDiff = (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return a.nameEn.localeCompare(b.nameEn);
  });

export const CategoriesPage = () => {
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  useEffect(() => {
    document.body.style.overflow = showForm ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [showForm]);

  const [editing, setEditing] = useState<Category | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Category | null>(null);
  const [formValues, setFormValues] = useState({
    scheduledOnly: false,
    nameEn: "",
    nameMy: "",
    nameTh: "",
    description: "",
    orderIndex: "0",
  });

  const loadCategories = async () => {
    setLoading(true);
    try {
      const data = await listCategories();
      setCategories(sortCategories(data));
    } catch (error) {
      setCategories([]);
      toast.error(getErrorMessage(error, "Unable to load categories"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCategories();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setFormValues({
      scheduledOnly: false,
      nameEn: "",
      nameMy: "",
      nameTh: "",
      description: "",
      orderIndex: String(categories.length),
    });
    setShowForm(true);
  };

  const openEdit = (category: Category) => {
    setEditing(category);
    setFormValues({
      scheduledOnly: category.scheduledOnly ?? false,
      nameEn: category.nameEn,
      nameMy: category.nameMy,
      nameTh: category.nameTh,
      description: category.description ?? "",
      orderIndex: String(category.orderIndex ?? 0),
    });
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!formValues.nameEn.trim()) {
      toast.error("English name is required");
      return;
    }

    const parsedOrderIndex = Number(formValues.orderIndex);
    if (!Number.isInteger(parsedOrderIndex) || parsedOrderIndex < 0) {
      toast.error("Order number must be 0 or greater");
      return;
    }

    try {
      const payload = {
        scheduledOnly: formValues.scheduledOnly,
        nameEn: formValues.nameEn,
        nameMy: formValues.nameMy.trim() || undefined,
        nameTh: formValues.nameTh.trim() || undefined,
        description: formValues.description.trim() || undefined,
        orderIndex: parsedOrderIndex,
      };

      if (editing) {
        const updated = await updateCategory(editing.id, payload);
        setCategories((prev) =>
          sortCategories(prev.map((item) => (item.id === editing.id ? updated : item))),
        );
        toast.success("Category updated");
      } else {
        const created = await createCategory(payload);
        setCategories((prev) => sortCategories([...prev, created]));
        toast.success("Category created");
      }
      setShowForm(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save category"));
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;

    try {
      await deleteCategory(confirmDelete.id);
      setCategories((prev) => prev.filter((item) => item.id !== confirmDelete.id));
      toast.success("Category archived");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to archive category"));
    } finally {
      setConfirmDelete(null);
    }
  };

  const formTitle = useMemo(() => (editing ? "Edit Category" : "Add Category"), [editing]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2>{isAdmin ? "Category Management" : "Categories"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse the categories in your catalog
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={openCreate}
            className="rounded-lg bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90"
          >
            Add Category
          </button>
        )}
      </div>

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : categories.length === 0 ? (
        <EmptyState
          title="No categories yet"
          description={isAdmin ? "Create your first category to group menu items." : undefined}
          action={
            isAdmin && (
              <button
                onClick={openCreate}
                className="mt-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
              >
                Add Category
              </button>
            )
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {categories.map((category) => (
            <div
              key={category.id}
              className="rounded-xl border border-border bg-card p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-md bg-primary/10 px-2 text-sm font-semibold text-primary">
                      {(category.orderIndex ?? 0) + 1}
                    </span>
                    <div>
                      <h4>{category.nameEn}</h4>
                      <p className="text-xs text-muted-foreground">
                        {category.nameTh} · {category.nameMy}
                      </p>
                    </div>
                  </div>
                </div>
                {isAdmin && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => openEdit(category)}
                      className="rounded-lg bg-primary/10 px-3 py-1 text-sm text-primary hover:bg-primary/20"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => setConfirmDelete(category)}
                      className="rounded-lg bg-destructive/10 px-3 py-1 text-sm text-destructive hover:bg-destructive/20"
                    >
                      Archive
                    </button>
                  </div>
                )}
              </div>
              {category.description && (
                <p className="mt-2 text-sm text-muted-foreground">{category.description}</p>
              )}
            </div>
          ))}
        </div>
      )}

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
            <h3 className="mb-4">{formTitle}</h3>
            <label className="mb-4 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={formValues.scheduledOnly}
                onChange={(e) => setFormValues({ ...formValues, scheduledOnly: e.target.checked })}
              />
              Sell items only on days selected in Daily Specials. Unscheduled items will be
              unavailable.
            </label>
            <div className="space-y-3">
              <div>
                <label className="text-sm">Name (English)</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.nameEn}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      nameEn: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-sm">Name (Thai)</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.nameTh}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      nameTh: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-sm">Name (Burmese)</label>
                <input
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.nameMy}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      nameMy: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-sm">Description</label>
                <textarea
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  rows={3}
                  value={formValues.description}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      description: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-sm">Order Number</label>
                <input
                  type="number"
                  min={0}
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={formValues.orderIndex}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      orderIndex: event.target.value,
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
        open={isAdmin && !!confirmDelete}
        title="Archive category?"
        description="Its items will disappear from checkout and exchanges. Existing orders and returns are preserved."
        confirmText="Archive"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
};
