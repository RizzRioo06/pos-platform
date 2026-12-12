import { Edit, Eye, Image, Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  createMenu,
  deleteMenu,
  listMenuAdmin,
  updateAvailability,
  updateMenu,
  getMenuDetails,
  updateMenuItemStock,
} from "../../../api/menuApi";
import { listAddOns, assignAddOnsToMenuItem } from "../../../api/addonApi";
import { listModifierGroups, assignModifierGroupsToMenuItem } from "../../../api/modifierApi";
import { API_BASE_URL } from "../../../api/client";
import { listCategories } from "../../../api/categoryApi";
import { uploadImage } from "../../../api/uploadApi";
import { createDailyMenuItem } from "../../../api/dailyMenuApi";
import type { Category, MenuItem, AddOn, ModifierGroup } from "../../../types/domain";
import { useLanguage } from "../../../contexts/LanguageContext";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { ImageWithFallback } from "../../../shared/ui/ImageWithFallback";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { MultiSelectDropdown } from "../../../shared/ui/MultiSelectDropdown";
import { StockInputs } from "../../../shared/ui/StockInputs";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { createDailyItemSchema, type CreateDailyItemFormData } from "../../../utils/validators";
import { MenuViewToggle } from "../../../shared/ui/MenuViewToggle";
import { useMenuViewPreference } from "../../../utils/menuViewPreference";

interface MenuFormValues {
  nameEn: string;
  nameMy: string;
  nameTh: string;
  descriptionEn: string;
  descriptionMy: string;
  descriptionTh: string;
  price: string;
  boxFeeEnabled: boolean;
  boxFee: string;
  categoryId: string;
  isAvailable: boolean;
  allowAddOns: boolean;
  allowModifiers: boolean;
  hasStockTracking: boolean;
  stock: number | null;
  initialStock: number | null;
  addOnIds: string[];
  modifierGroupIds: string[];
}

const resolveImageUrl = (imageUrl?: string | null) => {
  if (!imageUrl) return null;
  return imageUrl.startsWith("/") ? `${API_BASE_URL}${imageUrl}` : imageUrl;
};

const getStockDisplay = (item: MenuItem) => {
  if (!item.hasStockTracking) {
    return {
      label: "Not tracked",
      className: "border-border bg-muted text-muted-foreground",
    };
  }

  const currentStock = Math.max(0, Number(item.stock ?? 0));
  if (currentStock === 0) {
    return {
      label: "Out of stock",
      className: "border-destructive/30 bg-destructive/10 text-destructive",
    };
  }

  const initialStock = Math.max(0, Number(item.initialStock ?? 0));
  const lowStockThreshold = initialStock > 0 ? Math.max(1, Math.ceil(initialStock * 0.2)) : 5;
  if (currentStock <= lowStockThreshold) {
    return {
      label: `Low stock: ${currentStock}`,
      className: "border-warning/30 bg-warning/10 text-warning",
    };
  }

  return {
    label: `Stock: ${currentStock}`,
    className: "border-success/30 bg-success/10 text-success",
  };
};

export function MenuPage() {
  const { language } = useLanguage();
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [addOns, setAddOns] = useState<AddOn[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [showDailyItemForm, setShowDailyItemForm] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);

  useEffect(() => {
    if (showForm || showDailyItemForm) {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
    return undefined;
  }, [showForm, showDailyItemForm]);
  const [confirmDelete, setConfirmDelete] = useState<MenuItem | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [selectedMenuIds, setSelectedMenuIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSavingMenu, setIsSavingMenu] = useState(false);
  const [isCreatingDailyItem, setIsCreatingDailyItem] = useState(false);
  const [viewMode, setViewMode] = useMenuViewPreference("pos-platform.admin.menuView.v1");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{ src: string; alt: string } | null>(null);
  const [formValues, setFormValues] = useState<MenuFormValues>({
    nameEn: "",
    nameMy: "",
    nameTh: "",
    descriptionEn: "",
    descriptionMy: "",
    descriptionTh: "",
    price: "",
    boxFeeEnabled: false,
    boxFee: "5",
    categoryId: "",
    isAvailable: true,
    allowAddOns: false,
    allowModifiers: false,
    hasStockTracking: false,
    stock: null,
    initialStock: null,
    addOnIds: [],
    modifierGroupIds: [],
  });
  const [dailyItemFormValues, setDailyItemFormValues] = useState<CreateDailyItemFormData>({
    nameEn: "",
    nameMy: "",
    nameTh: "",
    categoryId: "",
    mainPrice: 0,
    addOnPrice: 0,
    modifierGroupId: "",
  });
  const [dailyItemErrors, setDailyItemErrors] = useState<Record<string, string>>({})

  const loadMenu = async () => {
    setLoading(true);
    try {
      const [menuData, categoryData, addOnData, modifierGroupData] = await Promise.all([
        listMenuAdmin(),
        listCategories(),
        listAddOns(),
        listModifierGroups(),
      ]);
      setMenuItems(menuData ?? []);
      setCategories(categoryData ?? []);
      setAddOns(addOnData ?? []);
      setModifierGroups(modifierGroupData ?? []);
      
      console.log("Add-ons loaded:", addOnData?.length ?? 0);
      console.log("Modifier Groups loaded:", modifierGroupData?.length ?? 0);
    } catch (error) {
      console.error("Error loading menu:", error);
      setMenuItems([]);
      setCategories([]);
      setAddOns([]);
      setModifierGroups([]);
      toast.error(getErrorMessage(error, "Unable to load menu items"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMenu();
  }, []);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview(null);
      return;
    }

    const preview = URL.createObjectURL(imageFile);
    setImagePreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [imageFile]);

  const getDisplayName = (item: { nameEn?: string; nameMy?: string; nameTh?: string }) => {
    if (language === "MM") return item.nameMy || item.nameEn || item.nameTh || "";
    if (language === "TH") return item.nameTh || item.nameEn || item.nameMy || "";
    return item.nameEn || item.nameMy || item.nameTh || "";
  };

  const openImagePreview = (item: MenuItem) => {
    const src = resolveImageUrl(item.imageUrl);
    if (!src) return;
    setPreviewTarget({ src, alt: getDisplayName(item) });
  };

  const categoryMap = useMemo(() => {
    return new Map(categories.map((category) => [category.id, category]));
  }, [categories]);

  const filteredItems = useMemo(() => {
    let items = menuItems;
    if (selectedCategory !== "all") {
      items = items.filter((item) => item.categoryId === selectedCategory);
    }

    const q = searchQuery?.trim().toLowerCase();
    if (q) {
      items = items.filter((item) => {
        return (
          (item.nameEn ?? "").toLowerCase().includes(q) ||
          (item.nameMy ?? "").toLowerCase().includes(q) ||
          (item.nameTh ?? "").toLowerCase().includes(q) ||
          (item.descriptionEn ?? "").toLowerCase().includes(q) ||
          (item.descriptionMy ?? "").toLowerCase().includes(q) ||
          (item.descriptionTh ?? "").toLowerCase().includes(q)
        );
      });
    }

    return items;
  }, [menuItems, selectedCategory, searchQuery]);

  const visibleItemIds = useMemo(() => filteredItems.map((item) => item.id), [filteredItems]);
  const selectedVisibleIds = useMemo(
    () => visibleItemIds.filter((id) => selectedMenuIds.includes(id)),
    [selectedMenuIds, visibleItemIds],
  );
  const allVisibleSelected =
    visibleItemIds.length > 0 && selectedVisibleIds.length === visibleItemIds.length;

  const openCreate = () => {
    setEditingItem(null);
    setFormValues({
      nameEn: "",
      nameMy: "",
      nameTh: "",
      descriptionEn: "",
      descriptionMy: "",
      descriptionTh: "",
      price: "",
      boxFeeEnabled: false,
      boxFee: "5",
      categoryId: categories[0]?.id ?? "",
      isAvailable: true,
      allowAddOns: false,
      allowModifiers: false,
      hasStockTracking: false,
      stock: null,
      initialStock: null,
      addOnIds: [],
      modifierGroupIds: [],
    });
    setImageFile(null);
    setShowForm(true);
  };

  const openEdit = async (item: MenuItem) => {
    try {
      // Reset form state first
      setFormValues((prev) => ({
        ...prev,
        nameEn: "",
        nameMy: "",
        nameTh: "",
        descriptionEn: "",
        descriptionMy: "",
        descriptionTh: "",
        price: "",
        boxFeeEnabled: false,
        boxFee: "5",
        categoryId: "",
        allowAddOns: false,
        allowModifiers: false,
        hasStockTracking: false,
        stock: null,
        initialStock: null,
        addOnIds: [],
        modifierGroupIds: [],
      }));

      const details = await getMenuDetails(item.id);
      setEditingItem(details);
      
      // Set form values after loading details
      setFormValues({
        nameEn: details.nameEn,
        nameMy: details.nameMy,
        nameTh: details.nameTh,
        descriptionEn: details.descriptionEn ?? "",
        descriptionMy: details.descriptionMy ?? "",
        descriptionTh: details.descriptionTh ?? "",
        price: details.price.toString(),
        boxFeeEnabled: details.boxFeeEnabled ?? false,
        boxFee: String(details.boxFee ?? 5),
        categoryId: details.categoryId,
        isAvailable: details.isAvailable,
        allowAddOns: details.allowAddOns ?? false,
        allowModifiers: details.allowModifiers ?? false,
        hasStockTracking: details.hasStockTracking ?? false,
        stock: details.stock ?? null,
        initialStock: details.initialStock ?? null,
        addOnIds: details.assignedAddOns?.map((addon) => addon.id) ?? [],
        modifierGroupIds:
          details.assignedModifierGroups
            ?.filter((entry) => {
              const group = (entry as any).modifierGroup ?? entry;
              return group?.isActive !== false;
            })
            .map((entry) => {
              const group = (entry as any).modifierGroup ?? entry;
              return group.id;
            })
            .filter(Boolean) ?? [],
      });
      setImageFile(null);
      setImagePreview(resolveImageUrl(details.imageUrl));
      setShowForm(true);
    } catch (error) {
      console.error("Error loading menu details:", error);
      toast.error(getErrorMessage(error, "Unable to load menu item details"));
    }
  };

  const handleSave = async () => {
    if (isSavingMenu) return;

    if (!formValues.nameEn.trim()) {
      toast.error("English name is required");
      return;
    }
    if (!formValues.categoryId) {
      toast.error("Select a category");
      return;
    }
    if (!formValues.price || Number(formValues.price) <= 0) {
      toast.error("Price must be greater than 0");
      return;
    }
    if (formValues.boxFeeEnabled && Number(formValues.boxFee) < 0) {
      toast.error("Box fee cannot be negative");
      return;
    }
    if (formValues.hasStockTracking && !formValues.initialStock) {
      toast.error("Initial stock is required when stock tracking is enabled");
      return;
    }

    setIsSavingMenu(true);
    try {
      let uploadedUrl: string | null = editingItem?.imageUrl ?? null;
      if (imageFile) {
        const upload = await uploadImage(imageFile);
        uploadedUrl = upload.url || upload.path || uploadedUrl;
      }

      // Payload for basic menu item - only include fields with values
      const payload: any = {
        nameEn: formValues.nameEn,
        nameMy: formValues.nameMy,
        nameTh: formValues.nameTh,
        price: Number(formValues.price),
        boxFeeEnabled: formValues.boxFeeEnabled,
        boxFee: Number(formValues.boxFee || 0),
        categoryId: formValues.categoryId,
        allowAddOns: formValues.allowAddOns,
        allowModifiers: formValues.allowModifiers,
        hasStockTracking: formValues.hasStockTracking,
      };

      // Only add optional fields if they have values
      if (formValues.descriptionEn?.trim()) {
        payload.descriptionEn = formValues.descriptionEn;
      }
      if (formValues.descriptionMy?.trim()) {
        payload.descriptionMy = formValues.descriptionMy;
      }
      if (formValues.descriptionTh?.trim()) {
        payload.descriptionTh = formValues.descriptionTh;
      }
      if (uploadedUrl) {
        payload.imageUrl = uploadedUrl;
      }
      if (formValues.hasStockTracking) {
        payload.stock = formValues.stock;
        payload.initialStock = formValues.initialStock;
      }

      if (editingItem) {
        const updated = await updateMenu(editingItem.id, payload);
        setMenuItems((prev) =>
          prev.map((item) => (item.id === editingItem.id ? updated : item)),
        );
        
        // Update stock if it changed
        if (formValues.hasStockTracking && formValues.stock !== editingItem.stock) {
          await updateMenuItemStock(editingItem.id, formValues.stock ?? 0);
        }

        // Update add-ons assignment (separate API call)
        if (formValues.allowAddOns) {
          try {
            await assignAddOnsToMenuItem(editingItem.id, formValues.addOnIds);
          } catch (error) {
            console.error("Error assigning add-ons:", error);
            toast.error(getErrorMessage(error, "Failed to assign add-ons"));
          }
        }

        // Update modifiers assignment (separate API call)
        if (formValues.allowModifiers) {
          try {
            await assignModifierGroupsToMenuItem(editingItem.id, formValues.modifierGroupIds);
          } catch (error) {
            console.error("Error assigning modifiers:", error);
            toast.error(getErrorMessage(error, "Failed to assign modifiers"));
          }
        }

        toast.success("Menu item updated");
      } else {
        const created = await createMenu(payload);
        setMenuItems((prev) => [created, ...prev]);

        // Assign add-ons (separate API call)
        if (formValues.allowAddOns && formValues.addOnIds.length > 0) {
          try {
            await assignAddOnsToMenuItem(created.id, formValues.addOnIds);
          } catch (error) {
            console.error("Error assigning add-ons:", error);
            toast.error(getErrorMessage(error, "Failed to assign add-ons"));
          }
        }

        // Assign modifiers (separate API call)
        if (formValues.allowModifiers && formValues.modifierGroupIds.length > 0) {
          try {
            await assignModifierGroupsToMenuItem(created.id, formValues.modifierGroupIds);
          } catch (error) {
            console.error("Error assigning modifiers:", error);
            toast.error(getErrorMessage(error, "Failed to assign modifiers"));
          }
        }

        toast.success("Menu item created");
      }
      setShowForm(false);
    } catch (error) {
      console.error("Error saving menu item:", error);
      toast.error(getErrorMessage(error, "Unable to save menu item"));
    } finally {
      setIsSavingMenu(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      await deleteMenu(confirmDelete.id);
      setMenuItems((prev) => prev.filter((item) => item.id !== confirmDelete.id));
      setSelectedMenuIds((prev) => prev.filter((id) => id !== confirmDelete.id));
      toast.success("Menu item deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete menu item"));
    } finally {
      setConfirmDelete(null);
    }
  };

  const toggleMenuSelection = (id: string) => {
    setSelectedMenuIds((prev) =>
      prev.includes(id) ? prev.filter((selectedId) => selectedId !== id) : [...prev, id],
    );
  };

  const toggleSelectVisible = () => {
    setSelectedMenuIds((prev) => {
      if (allVisibleSelected) {
        return prev.filter((id) => !visibleItemIds.includes(id));
      }

      return Array.from(new Set([...prev, ...visibleItemIds]));
    });
  };

  const handleBulkDelete = async () => {
    const idsToDelete = [...selectedMenuIds];
    if (idsToDelete.length === 0) return;

    setIsDeleting(true);
    try {
      await Promise.all(idsToDelete.map((id) => deleteMenu(id)));
      setMenuItems((prev) => prev.filter((item) => !idsToDelete.includes(item.id)));
      setSelectedMenuIds([]);
      toast.success(`${idsToDelete.length} menu items deleted`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete selected menu items"));
      await loadMenu();
    } finally {
      setIsDeleting(false);
      setConfirmBulkDelete(false);
    }
  };

  const handleToggleAvailability = async (item: MenuItem) => {
    try {
      const updated = await updateAvailability(item.id, !item.isAvailable);
      setMenuItems((prev) =>
        prev.map((menuItem) => (menuItem.id === item.id ? updated : menuItem)),
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update availability"));
    }
  };

  const openDailyItemForm = () => {
    setShowDailyItemForm(true);
    setDailyItemFormValues({
      nameEn: "",
      nameMy: "",
      nameTh: "",
      categoryId: categories[0]?.id ?? "",
      mainPrice: 0,
      addOnPrice: 0,
      modifierGroupId: modifierGroups.find(g => g.isActive)?.id ?? "",
    });
    setDailyItemErrors({});
  };

  const handleCreateDailyItem = async () => {
    if (isCreatingDailyItem) return;

    try {
      // Validate form
      const validationResult = createDailyItemSchema.safeParse(dailyItemFormValues);
      if (!validationResult.success) {
        const errors: Record<string, string> = {};
        validationResult.error.issues.forEach(err => {
          if (err.path) {
            errors[err.path[0] as string] = err.message;
          }
        });
        setDailyItemErrors(errors);
        return;
      }

      setIsCreatingDailyItem(true);
      // Create daily item
      const response = await createDailyMenuItem({
        ...dailyItemFormValues,
        nameMy: dailyItemFormValues.nameMy?.trim() || undefined,
        nameTh: dailyItemFormValues.nameTh?.trim() || undefined,
      });
      
      // Add to menu items list
      setMenuItems((prev) => [response.menuItem, ...prev]);
      
      toast.success("Daily item created successfully");
      setShowDailyItemForm(false);
    } catch (error) {
      console.error("Error creating daily item:", error);
      toast.error(getErrorMessage(error, "Unable to create daily item"));
    } finally {
      setIsCreatingDailyItem(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2>Menu Management</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage menu items, pricing, and availability
          </p>
        </div>
        <div className="flex w-full min-w-0 flex-col gap-3 lg:w-auto lg:max-w-[720px]">
          <div className="relative w-full lg:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search menu (any language)"
              className="w-full rounded-lg border border-border bg-background px-10 py-2 text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-stretch gap-2">
            <MenuViewToggle value={viewMode} onChange={setViewMode} />
            <button
              onClick={openDailyItemForm}
              className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-center text-white hover:bg-amber-700 sm:flex-none"
            >
              <Plus className="h-5 w-5" />
              Create Daily Item
            </button>
            <button
              onClick={openCreate}
              className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-center text-primary-foreground hover:bg-primary/90 sm:flex-none"
            >
              <Plus className="h-5 w-5" />
              Add Menu Item
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-60" />
          <Skeleton className="h-60" />
          <Skeleton className="h-60" />
        </div>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto pb-2">
            <button
              onClick={() => setSelectedCategory("all")}
              className={`shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm ${
                selectedCategory === "all"
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-card hover:bg-muted"
              }`}
            >
              All
            </button>
            {categories.map((category) => (
              <button
                key={category.id}
                onClick={() => setSelectedCategory(category.id)}
                className={`shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm ${
                  selectedCategory === category.id
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card hover:bg-muted"
                }`}
              >
                {category.nameEn}
              </button>
            ))}
          </div>

          {selectedMenuIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border"
                  checked={allVisibleSelected}
                  onChange={toggleSelectVisible}
                />
                Select visible
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">
                  {selectedMenuIds.length} selected
                </span>
                {selectedMenuIds.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedMenuIds([])}
                      className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDelete(true)}
                      className="flex items-center gap-2 rounded-lg bg-destructive px-3 py-2 text-sm text-destructive-foreground hover:bg-destructive/90"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete selected
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {filteredItems.length === 0 ? (
            <EmptyState
              title="No menu items"
              description="Add your first menu item to get started."
              action={
                <button
                  onClick={openCreate}
                  className="mt-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
                >
                  Add Menu Item
                </button>
              }
            />
          ) : (
            <div
              className={
                viewMode === "grid"
                  ? "grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  : "space-y-2"
              }
            >
              {filteredItems.map((item) => {
                const category = categoryMap.get(item.categoryId);
                const stockDisplay = getStockDisplay(item);
                const isSelected = selectedMenuIds.includes(item.id);
                if (viewMode === "list") {
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-4 shadow-sm ${
                        isSelected
                          ? "border-primary bg-primary/5"
                          : "border-border bg-card"
                      }`}
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                        <label className="flex items-center gap-2 text-sm font-medium lg:self-center">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-border"
                            checked={isSelected}
                            onChange={() => toggleMenuSelection(item.id)}
                            aria-label={`Select ${item.nameEn}`}
                          />
                        </label>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <h4 className="truncate">{getDisplayName(item)}</h4>
                            <span className="font-semibold text-primary">
                              {formatCurrency(item.price)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {category?.nameEn ?? "Uncategorized"}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {item.imageUrl && (
                            <button
                              type="button"
                              onClick={() => openImagePreview(item)}
                              className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-xs font-medium hover:bg-muted"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Preview
                            </button>
                          )}
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${stockDisplay.className}`}
                          >
                            {stockDisplay.label}
                          </span>
                          <button
                            onClick={() => handleToggleAvailability(item)}
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${
                              item.isAvailable
                                ? "bg-success/20 text-success"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {item.isAvailable ? "Available" : "Unavailable"}
                          </button>
                        </div>

                        <div className="flex gap-2 lg:w-44">
                          <button
                            onClick={() => openEdit(item)}
                            className="flex-1 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary hover:bg-primary/20"
                          >
                            <Edit className="mr-1 inline h-4 w-4" />
                            Edit
                          </button>
                          <button
                            onClick={() => setConfirmDelete(item)}
                            className="flex-1 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive hover:bg-destructive/20"
                          >
                            <Trash2 className="mr-1 inline h-4 w-4" />
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                }
                return (
                  <div
                    key={item.id}
                    className={`overflow-hidden rounded-xl border shadow-sm ${
                      isSelected
                        ? "border-primary bg-primary/5"
                        : "border-border bg-card"
                    }`}
                  >
                    <div className="p-3 pb-0">
                      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl bg-muted">
                        <label className="absolute left-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card/95 shadow-sm">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-border"
                            checked={isSelected}
                            onChange={() => toggleMenuSelection(item.id)}
                            aria-label={`Select ${item.nameEn}`}
                          />
                        </label>
                        {item.imageUrl ? (
                          <button
                            type="button"
                            onClick={() => openImagePreview(item)}
                            className="h-full w-full cursor-zoom-in"
                            aria-label={`Preview ${getDisplayName(item)} image`}
                          >
                            <ImageWithFallback
                              src={resolveImageUrl(item.imageUrl) ?? ""}
                              alt={item.nameEn}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ) : (
                          <div className="flex flex-col items-center gap-2 text-muted-foreground">
                            <Image className="h-8 w-8" />
                            <span className="text-xs">No image</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="space-y-3 px-4 py-4">
                      <div>
                        <div className="flex items-start justify-between">
                          <h4>{getDisplayName(item)}</h4>
                          <span className="text-sm text-primary">
                            {formatCurrency(item.price)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {category?.nameEn ?? "Uncategorized"}
                        </p>
                        <div
                          className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${stockDisplay.className}`}
                        >
                          {stockDisplay.label}
                        </div>
                      </div>

                      <button
                        onClick={() => handleToggleAvailability(item)}
                        className={`w-full rounded-lg px-3 py-2 text-sm ${
                          item.isAvailable
                            ? "bg-success/20 text-success hover:bg-success/30"
                            : "bg-muted text-muted-foreground hover:bg-muted/80"
                        }`}
                      >
                        {item.isAvailable ? "Available" : "Unavailable"}
                      </button>

                      <div className="flex flex-wrap gap-2 text-xs">
                        {item.allowAddOns && (
                          <span className="rounded-full bg-primary/10 px-2 py-1 text-primary">
                            Add-ons
                          </span>
                        )}
                        {item.allowModifiers && (
                          <span className="rounded-full bg-secondary px-2 py-1 text-secondary-foreground">
                            Modifiers
                          </span>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <button
                          onClick={() => openEdit(item)}
                          className="flex-1 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary hover:bg-primary/20"
                        >
                          <Edit className="mr-1 inline h-4 w-4" />
                          Edit
                        </button>
                        <button
                          onClick={() => setConfirmDelete(item)}
                          className="flex-1 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive hover:bg-destructive/20"
                        >
                          <Trash2 className="mr-1 inline h-4 w-4" />
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {previewTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setPreviewTarget(null)}
        >
          <div
            className="relative w-full max-w-4xl overflow-hidden rounded-2xl bg-card shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewTarget(null)}
              className="absolute right-3 top-3 z-10 rounded-full bg-black/65 p-2 text-white transition hover:bg-black/80"
              aria-label="Close image preview"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="flex items-center justify-center bg-muted">
              <ImageWithFallback
                src={previewTarget.src}
                alt={previewTarget.alt}
                className="max-h-[85vh] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
          <div className="w-full max-w-lg rounded-xl border border-border bg-card shadow-sm max-h-[90vh] overflow-hidden">
            <div className="flex items-start justify-between border-b border-border px-6 py-4">
              <h3 className="text-lg font-semibold">
                {editingItem ? "Edit Menu Item" : "Add Menu Item"}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                disabled={isSavingMenu}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                aria-label="Close menu form"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto max-h-[calc(90vh-72px)]">
              <div className="space-y-3">
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="text-sm font-medium">Name (English) *</label>
                  <input
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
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
                  <label className="text-sm font-medium">Name (Thai)</label>
                  <input
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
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
                  <label className="text-sm font-medium">Name (Burmese)</label>
                  <input
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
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
                  <label className="text-sm font-medium">Price (THB) *</label>
                  <input
                    type="number"
                    step="0.01"
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                    value={formValues.price}
                    onChange={(event) =>
                      setFormValues((prev) => ({
                        ...prev,
                        price: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="text-sm font-medium">Box Fee</label>
                  <div className="mt-1 flex gap-3">
                    <input
                      type="checkbox"
                      checked={formValues.boxFeeEnabled}
                      onChange={(event) =>
                        setFormValues((prev) => ({
                          ...prev,
                          boxFeeEnabled: event.target.checked,
                        }))
                      }
                      className="mt-2 h-4 w-4"
                    />
                    <div className="flex-1">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="w-full rounded-lg border border-border bg-background px-3 py-2"
                        value={formValues.boxFee}
                        onChange={(event) =>
                          setFormValues((prev) => ({
                            ...prev,
                            boxFee: event.target.value,
                          }))
                        }
                        disabled={!formValues.boxFeeEnabled}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">
                        Applied to takeaway and delivery orders. Default is 5 THB.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-sm font-medium">Category *</label>
                <select
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                  value={formValues.categoryId}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      categoryId: event.target.value,
                    }))
                  }
                >
                  <option value="">Select a category</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.nameEn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="text-sm font-medium">Description (English)</label>
                  <textarea
                    rows={2}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                    value={formValues.descriptionEn}
                    onChange={(event) =>
                      setFormValues((prev) => ({
                        ...prev,
                        descriptionEn: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="text-sm font-medium">Description (Thai)</label>
                  <textarea
                    rows={2}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                    value={formValues.descriptionTh}
                    onChange={(event) =>
                      setFormValues((prev) => ({
                        ...prev,
                        descriptionTh: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>

              <div>
                <label className="text-sm font-medium">Description (Burmese)</label>
                <textarea
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                  value={formValues.descriptionMy}
                  onChange={(event) =>
                    setFormValues((prev) => ({
                      ...prev,
                      descriptionMy: event.target.value,
                    }))
                  }
                />
              </div>

              <div>
                <label className="text-sm font-medium">Image</label>
                <input
                  type="file"
                  accept="image/*"
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                  onChange={(event) =>
                    setImageFile(event.target.files?.[0] ?? null)
                  }
                />
                {imagePreview && (
                  <img
                    src={imagePreview}
                    alt="Preview"
                    className="mt-3 h-32 w-full rounded-lg object-cover"
                  />
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  Uploaded images are stored on the server.
                </p>
              </div>

              {/* Stock Tracking Enable Button */}
              <button
                type="button"
                onClick={() =>
                  setFormValues((prev) => ({
                    ...prev,
                    hasStockTracking: !prev.hasStockTracking,
                  }))
                }
                className={`w-full rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  formValues.hasStockTracking
                    ? "bg-primary/20 text-primary border border-primary/30"
                    : "bg-muted text-muted-foreground border border-border hover:bg-muted/80"
                }`}
              >
                {formValues.hasStockTracking ? "✓ Stock Tracking Enabled" : "+ Enable Stock Tracking"}
              </button>

              {formValues.hasStockTracking && (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
                  <StockInputs
                    hasStockTracking={formValues.hasStockTracking}
                    onStockTrackingChange={(value) =>
                      setFormValues((prev) => ({
                        ...prev,
                        hasStockTracking: value,
                      }))
                    }
                    stock={formValues.stock}
                    onStockChange={(value) =>
                      setFormValues((prev) => ({
                        ...prev,
                        stock: value,
                      }))
                    }
                    initialStock={formValues.initialStock}
                    onInitialStockChange={(value) =>
                      setFormValues((prev) => ({
                        ...prev,
                        initialStock: value,
                      }))
                    }
                  />
                </div>
              )}

              {/* Add-ons Enable Button */}
              <button
                type="button"
                onClick={() =>
                  setFormValues((prev) => ({
                    ...prev,
                    allowAddOns: !prev.allowAddOns,
                  }))
                }
                className={`w-full rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  formValues.allowAddOns
                    ? "bg-primary/20 text-primary border border-primary/30"
                    : "bg-muted text-muted-foreground border border-border hover:bg-muted/80"
                }`}
              >
                {formValues.allowAddOns ? "✓ Add-ons Enabled" : "+ Enable Add-ons"}
              </button>

              {formValues.allowAddOns && (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
                  <MultiSelectDropdown
                    label="Select Available Add-ons"
                    options={addOns.map((addon) => ({
                      id: addon.id,
                      label: `${getDisplayName(addon)} (+${formatCurrency(addon.price)})`,
                    }))}
                    selectedIds={formValues.addOnIds}
                    onChange={(ids) =>
                      setFormValues((prev) => ({
                        ...prev,
                        addOnIds: ids,
                      }))
                    }
                  />
                </div>
              )}

              {/* Modifiers Enable Button */}
              <button
                type="button"
                onClick={() =>
                  setFormValues((prev) => ({
                    ...prev,
                    allowModifiers: !prev.allowModifiers,
                  }))
                }
                className={`w-full rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  formValues.allowModifiers
                    ? "bg-primary/20 text-primary border border-primary/30"
                    : "bg-muted text-muted-foreground border border-border hover:bg-muted/80"
                }`}
              >
                {formValues.allowModifiers ? "✓ Modifiers Enabled" : "+ Enable Modifiers"}
              </button>

              {formValues.allowModifiers && (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
                  <MultiSelectDropdown
                    label="Select Available Modifier Groups"
                    options={modifierGroups.filter((group) => group.isActive).map((group) => ({
                      id: group.id,
                      label: getDisplayName(group),
                    }))}
                    selectedIds={formValues.modifierGroupIds}
                    onChange={(ids) =>
                      setFormValues((prev) => ({
                        ...prev,
                        modifierGroupIds: ids,
                      }))
                    }
                  />
                </div>
              )}
            </div>

            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                disabled={isSavingMenu}
                className="flex-1 rounded-lg bg-muted px-4 py-2 text-foreground hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSavingMenu}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSavingMenu && <Loader2 className="h-4 w-4 animate-spin" />}
                {isSavingMenu ? (editingItem ? "Saving..." : "Creating...") : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete menu item?"
        description="This action cannot be undone."
        confirmText="Delete"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        title={`Delete ${selectedMenuIds.length} menu items?`}
        description="This action cannot be undone."
        confirmText="Delete selected"
        onConfirm={handleBulkDelete}
        onCancel={() => setConfirmBulkDelete(false)}
        isBusy={isDeleting}
      />

      {showDailyItemForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
          <div className="w-full max-w-lg rounded-xl border border-border bg-card shadow-sm max-h-[90vh] overflow-hidden">
            <div className="flex items-start justify-between border-b border-border px-6 py-4">
              <h3 className="text-lg font-semibold">Create Daily Item</h3>
              <button
                type="button"
                onClick={() => setShowDailyItemForm(false)}
                disabled={isCreatingDailyItem}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                aria-label="Close daily item form"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto max-h-[calc(90vh-72px)]">
              <div className="space-y-3">
                {/* Names Section */}
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:bg-amber-950 dark:border-amber-800">
                <h4 className="text-sm font-medium text-amber-900 dark:text-amber-100 mb-2">Item Names</h4>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">Name (English) *</label>
                    <input
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                      value={dailyItemFormValues.nameEn}
                      onChange={(e) =>
                        setDailyItemFormValues((prev) => ({
                          ...prev,
                          nameEn: e.target.value,
                        }))
                      }
                      placeholder="e.g., Pad Thai Special"
                    />
                    {dailyItemErrors.nameEn && (
                      <p className="mt-1 text-xs text-destructive">{dailyItemErrors.nameEn}</p>
                    )}
                  </div>
                  <div>
                    <label className="text-sm font-medium">Name (Burmese) *</label>
                    <input
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                      value={dailyItemFormValues.nameMy}
                      onChange={(e) =>
                        setDailyItemFormValues((prev) => ({
                          ...prev,
                          nameMy: e.target.value,
                        }))
                      }
                      placeholder="Myanmar name"
                    />
                    {dailyItemErrors.nameMy && (
                      <p className="mt-1 text-xs text-destructive">{dailyItemErrors.nameMy}</p>
                    )}
                  </div>
                  <div>
                    <label className="text-sm font-medium">Name (Thai) *</label>
                    <input
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                      value={dailyItemFormValues.nameTh}
                      onChange={(e) =>
                        setDailyItemFormValues((prev) => ({
                          ...prev,
                          nameTh: e.target.value,
                        }))
                      }
                      placeholder="Thai name"
                    />
                    {dailyItemErrors.nameTh && (
                      <p className="mt-1 text-xs text-destructive">{dailyItemErrors.nameTh}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Pricing Section */}
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:bg-emerald-950 dark:border-emerald-800">
                <h4 className="text-sm font-medium text-emerald-900 dark:text-emerald-100 mb-2">Pricing</h4>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">Main Menu Price (THB) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                      value={dailyItemFormValues.mainPrice || ""}
                      onChange={(e) =>
                        setDailyItemFormValues((prev) => ({
                          ...prev,
                          mainPrice:
                            e.target.value === "" ? 0 : Number(e.target.value),
                        }))
                      }
                      placeholder="0.00"
                    />
                    {dailyItemErrors.mainPrice && (
                      <p className="mt-1 text-xs text-destructive">{dailyItemErrors.mainPrice}</p>
                    )}
                  </div>
                  <div>
                    <label className="text-sm font-medium">Add-on Price (THB) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                      value={dailyItemFormValues.addOnPrice || ""}
                      onChange={(e) =>
                        setDailyItemFormValues((prev) => ({
                          ...prev,
                          addOnPrice:
                            e.target.value === "" ? 0 : Number(e.target.value),
                        }))
                      }
                      placeholder="0.00"
                    />
                    {dailyItemErrors.addOnPrice && (
                      <p className="mt-1 text-xs text-destructive">{dailyItemErrors.addOnPrice}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Category & Modifier Group Section */}
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:bg-blue-950 dark:border-blue-800">
                <h4 className="text-sm font-medium text-blue-900 dark:text-blue-100 mb-2">Menu & Add-on Settings</h4>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">Category *</label>
                    <select
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                      value={dailyItemFormValues.categoryId}
                      onChange={(e) =>
                        setDailyItemFormValues((prev) => ({
                          ...prev,
                          categoryId: e.target.value,
                        }))
                      }
                    >
                      <option value="">Select a category</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.nameEn}
                        </option>
                      ))}
                    </select>
                    {dailyItemErrors.categoryId && (
                      <p className="mt-1 text-xs text-destructive">{dailyItemErrors.categoryId}</p>
                    )}
                  </div>
                  <div>
                    <label className="text-sm font-medium">Modifier Group for Add-ons *</label>
                    <select
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                      value={dailyItemFormValues.modifierGroupId}
                      onChange={(e) =>
                        setDailyItemFormValues((prev) => ({
                          ...prev,
                          modifierGroupId: e.target.value,
                        }))
                      }
                    >
                      <option value="">Select a modifier group</option>
                      {modifierGroups.filter((g) => g.isActive).map((group) => (
                        <option key={group.id} value={group.id}>
                          {getDisplayName(group)}
                        </option>
                      ))}
                    </select>
                    {dailyItemErrors.modifierGroupId && (
                      <p className="mt-1 text-xs text-destructive">{dailyItemErrors.modifierGroupId}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setShowDailyItemForm(false)}
                disabled={isCreatingDailyItem}
                className="flex-1 rounded-lg bg-muted px-4 py-2 text-foreground hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateDailyItem}
                disabled={isCreatingDailyItem}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCreatingDailyItem && <Loader2 className="h-4 w-4 animate-spin" />}
                {isCreatingDailyItem ? "Creating..." : "Create Daily Item"}
              </button>
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
