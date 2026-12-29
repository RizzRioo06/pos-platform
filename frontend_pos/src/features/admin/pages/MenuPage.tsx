import { useAuthStore } from "../../../stores/authStore";
import { ProductLabelsDialog } from "../components/ProductLabelsDialog";
import { CatalogBulkDialog } from "../components/CatalogBulkDialog";
import { MoreCatalogFilters } from "../components/CatalogFilters";
import { defaultFilters, matchesCatalog } from "../lib/catalogBulk";
import { BrandImage } from "../../../shared/BrandImage";
import { ReceiveStockDialog } from "../components/ReceiveStockDialog";
import { useSearchParams } from "react-router-dom";
import { stockStatus } from "../catalog";
import {
  newCatalogForm,
  editCatalogForm,
  canAddVariant,
  newVariantForm,
  menuPayload,
  catalogIssue,
  stockedProduct,
  type MenuFormValues,
} from "../catalogEditor";
import { CatalogProductFields } from "../components/CatalogProductFields";
import { useCatalogTerms } from "../layout/shopBrand";
import { getOrderingSettings } from "../../../api/settingsApi";
import { Edit, Eye, Image, Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  createMenu,
  deleteMenu,
  listMenu,
  listMenuAdmin,
  updateAvailability,
  updateMenu,
  getMenuDetails,
} from "../../../api/menuApi";
import { listAddOns, assignAddOnsToMenuItem } from "../../../api/addonApi";
import { listModifierGroups, assignModifierGroupsToMenuItem } from "../../../api/modifierApi";
import { API_BASE_URL } from "../../../api/client";
import { listCategories } from "../../../api/categoryApi";
import { IMAGE_GUIDANCE, IMAGE_ACCEPT, imageIssue } from "../../../shared/imageUpload";
import { uploadImage } from "../../../api/uploadApi";
import { createDailyMenuItem } from "../../../api/dailyMenuApi";
import type {
  Category,
  MenuItem,
  MenuItemDetails,
  AddOn,
  ModifierGroup,
} from "../../../types/domain";
import { useLanguage } from "../../../contexts/LanguageContext";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { ImageWithFallback } from "../../../shared/ui/ImageWithFallback";
import { Button } from "../../../shared/ui/Button";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { MultiSelectDropdown } from "../../../shared/ui/MultiSelectDropdown";
import { CURRENCY_CODE, formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { createDailyItemSchema, type CreateDailyItemFormData } from "../../../utils/validators";
import { CatalogCsvTools } from "../components/CatalogCsvDialog";
import { MenuViewToggle } from "../../../shared/ui/MenuViewToggle";
import { useMenuViewPreference } from "../../../utils/menuViewPreference";

const resolveImageUrl = (imageUrl?: string | null) => {
  if (!imageUrl) return null;
  return imageUrl.startsWith("/") ? `${API_BASE_URL}${imageUrl}` : imageUrl;
};

const getStockDisplay = (item: MenuItem) => {
  const status = stockStatus(item);
  if (status === "untracked") {
    return {
      label: "Not tracked",
      className: "border-border bg-muted text-muted-foreground",
    };
  }

  const currentStock = Math.max(0, Number(item.stock ?? 0));
  if (status === "empty") {
    return {
      label: "Out of stock",
      className: "border-destructive/30 bg-destructive/10 text-destructive",
    };
  }

  if (status === "low") {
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
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  return <MenuView key={String(isAdmin)} isAdmin={isAdmin} />;
}

function MenuView({ isAdmin }: { isAdmin: boolean }) {
  const { item: itemLabel, catalog } = useCatalogTerms();
  const itemNoun = itemLabel.toLowerCase();
  const { language } = useLanguage();
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [addOns, setAddOns] = useState<AddOn[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroup[]>([]);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const editorRequest = useRef(0);
  const [variantSource, setVariantSource] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const requestedFilter = params.get("stock");
  const stockFilter =
    requestedFilter && ["low", "empty", "tracked", "untracked"].includes(requestedFilter)
      ? requestedFilter
      : "all";
  const setStockFilter = (filter: string) => {
    const updated = new URLSearchParams(params);
    if (filter === "all") updated.delete("stock");
    else updated.set("stock", filter);
    setSelectedMenuIds([]);
    setParams(updated, { replace: true });
  };
  const [searchQuery, setSearchQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [showDailyItemForm, setShowDailyItemForm] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItemDetails | null>(null);

  useEffect(() => {
    if (showForm || showDailyItemForm) {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
    return undefined;
  }, [showForm, showDailyItemForm]);
  const [receiving, setReceiving] = useState<MenuItem | null>(null);
  const productActions = (item: MenuItem) =>
    item.hasStockTracking && (
      <>
        <button
          type="button"
          onClick={() => setReceiving(item)}
          className="ml-2 py-1 text-xs font-semibold text-primary hover:underline"
        >
          + Receive
        </button>
        {canAddVariant(item) && (
          <button
            type="button"
            onClick={() => openVariant(item)}
            aria-label={"Add variant of " + item.nameEn}
            className="ml-2 py-1 text-xs font-semibold text-primary hover:underline"
          >
            + Add variant
          </button>
        )}
      </>
    );
  const [confirmDelete, setConfirmDelete] = useState<MenuItem | null>(null);
  const [filters, setFilters] = useState(defaultFilters);
  const [labelSelection, setLabelSelection] = useState<MenuItem[]>([]);
  const [bulkSelection, setBulkSelection] = useState<{ items: MenuItem[]; archive?: boolean }>();
  const [selectedMenuIds, setSelectedMenuIds] = useState<string[]>([]);
  const [isSavingMenu, setIsSavingMenu] = useState(false);
  const [isCreatingDailyItem, setIsCreatingDailyItem] = useState(false);
  const [viewMode, setViewMode] = useMenuViewPreference("pos-platform.admin.menuView.v1");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{ src: string; alt: string } | null>(null);
  const [formValues, setFormValues] = useState<MenuFormValues>(() => newCatalogForm());
  const [dailyItemFormValues, setDailyItemFormValues] = useState<CreateDailyItemFormData>({
    nameEn: "",
    nameMy: "",
    nameTh: "",
    categoryId: "",
    mainPrice: 0,
    addOnPrice: 0,
    modifierGroupId: "",
  });
  const [dailyItemErrors, setDailyItemErrors] = useState<Record<string, string>>({});

  const loadMenu = useCallback(async () => {
    setSelectedMenuIds([]);
    setLoading(true);
    setLoadError("");
    try {
      const [menuData, categoryData, addOnData, modifierGroupData] = await Promise.all([
        isAdmin ? listMenuAdmin(true) : listMenu(),
        listCategories(),
        isAdmin ? listAddOns() : [],
        isAdmin ? listModifierGroups() : [],
      ]);
      setMenuItems(menuData ?? []);
      setCategories(categoryData ?? []);
      setAddOns(addOnData ?? []);
      setModifierGroups(modifierGroupData ?? []);
    } catch (error) {
      console.error("Error loading menu:", error);
      setMenuItems([]);
      setCategories([]);
      setAddOns([]);
      setModifierGroups([]);
      setLoadError(getErrorMessage(error, "Unable to load items"));
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview(resolveImageUrl(editingItem?.imageUrl));
      return;
    }

    const preview = URL.createObjectURL(imageFile);
    setImagePreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [imageFile, editingItem]);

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
    let items = menuItems.filter((item) => matchesCatalog(item, filters));
    if (selectedCategory !== "all") {
      items = items.filter((item) => item.categoryId === selectedCategory);
    }

    if (stockFilter !== "all")
      items = items.filter((item) =>
        stockFilter === "tracked" ? item.hasStockTracking : stockStatus(item) === stockFilter,
      );
    const q = searchQuery?.trim().toLowerCase();
    if (q) {
      items = items.filter((item) => {
        return (
          [item.sku, item.barcode, item.productCode].some((code) =>
            code?.toLowerCase().includes(q),
          ) ||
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
  }, [menuItems, selectedCategory, searchQuery, stockFilter, filters]);

  const visibleItemIds = useMemo(() => filteredItems.map((item) => item.id), [filteredItems]);
  const selected = useMemo(() => new Set(selectedMenuIds), [selectedMenuIds]);
  const selectedVisible = useMemo(
    () => filteredItems.filter((item) => selected.has(item.id)),
    [filteredItems, selected],
  );
  const allVisibleSelected =
    visibleItemIds.length > 0 && selectedVisible.length === visibleItemIds.length;

  // A slow details request must never replace a newer edit or create draft.
  const openCreate = async () => {
    const request = ++editorRequest.current;
    try {
      const { settings } = await getOrderingSettings();
      if (request !== editorRequest.current) return;
      const category = categories.find((entry) => entry.id === selectedCategory) ?? categories[0];
      const draft = newCatalogForm(category?.id, settings.defaultBoxFee);
      setFormValues(settings.stockedProductDefault ? stockedProduct(draft) : draft);
      setEditingItem(null);
      setVariantSource(null);
      setImageFile(null);
      setImagePreview(null);
      setShowForm(true);
    } catch (error) {
      if (request === editorRequest.current)
        toast.error(getErrorMessage(error, "Unable to load the new item fee"));
    }
  };

  const openItem = async (item: MenuItem, variant: boolean) => {
    const request = ++editorRequest.current;
    try {
      const details = await getMenuDetails(item.id);
      if (request !== editorRequest.current) return;
      if (variant && (!canAddVariant(details) || details.productCode !== item.productCode)) {
        toast.error("This product changed. Reload the catalog before adding a variant.");
        return;
      }
      const draft = variant ? newVariantForm(details) : editCatalogForm(details);
      if (!categoryMap.has(draft.categoryId)) draft.categoryId = "";
      setFormValues(draft);
      setEditingItem(variant ? null : details);
      setVariantSource(variant ? details.nameEn : null);
      setImageFile(null);
      setImagePreview(variant ? null : resolveImageUrl(details.imageUrl));
      setShowForm(true);
    } catch (error) {
      if (request === editorRequest.current)
        toast.error(getErrorMessage(error, "Unable to load item details"));
    }
  };
  const openEdit = (item: MenuItem) => openItem(item, false);
  const openVariant = (item: MenuItem) => openItem(item, true);

  const handleSave = async () => {
    if (isSavingMenu) return;

    const issue = catalogIssue(formValues, menuItems, editingItem?.id);
    if (issue) {
      toast.error(issue);
      return;
    }

    setIsSavingMenu(true);
    try {
      let uploadedUrl: string | null = null;
      if (imageFile) {
        const upload = await uploadImage(imageFile);
        uploadedUrl = upload.url || upload.path || uploadedUrl;
      }

      const payload = menuPayload(formValues, editingItem, uploadedUrl);

      if (editingItem) {
        const updated = await updateMenu(editingItem.id, payload);
        setMenuItems((prev) => prev.map((item) => (item.id === editingItem.id ? updated : item)));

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

        toast.success(itemLabel + " updated");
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

        toast.success(itemLabel + " created");
      }
      setShowForm(false);
    } catch (error) {
      console.error("Error saving menu item:", error);
      toast.error(getErrorMessage(error, "Unable to save item"));
    } finally {
      setIsSavingMenu(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      await deleteMenu(confirmDelete.id);
      await loadMenu();
      toast.success(itemLabel + " deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete item"));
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
    setSelectedMenuIds(allVisibleSelected ? [] : visibleItemIds);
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
      modifierGroupId: modifierGroups.find((g) => g.isActive)?.id ?? "",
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
        validationResult.error.issues.forEach((err) => {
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
          <h2>{catalog}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {isAdmin ? "Manage" : "Browse"} {itemNoun}s, pricing, and availability
          </p>
        </div>
        <div className="flex w-full min-w-0 flex-col gap-3 lg:w-auto lg:max-w-[720px]">
          <div className="relative w-full lg:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={searchQuery}
              onChange={(e) => {
                setSelectedMenuIds([]);
                setSearchQuery(e.target.value);
              }}
              placeholder="Name, SKU or barcode"
              className="w-full rounded-lg border border-border bg-background px-10 py-2 text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMenuIds([]);
                  setSearchQuery("");
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-stretch gap-2">
            <select
              aria-label="Stock filter"
              value={stockFilter}
              onChange={(event) => setStockFilter(event.target.value)}
              className="rounded-lg border border-border bg-background px-3 text-sm"
            >
              <option value="all">All stock</option>
              <option value="low">Low stock</option>
              <option value="empty">Sold out</option>
              <option value="tracked">Tracked</option>
              <option value="untracked">Untracked</option>
            </select>
            <MenuViewToggle value={viewMode} onChange={setViewMode} />
            {isAdmin && (
              <>
                <CatalogCsvTools onImported={loadMenu} />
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
                  Add {itemLabel}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {loading ? (
        <div role="status" className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <span className="sr-only">Loading {itemNoun}s…</span>
          <Skeleton className="h-60" />
          <Skeleton className="h-60" />
          <Skeleton className="h-60" />
        </div>
      ) : loadError ? (
        <EmptyState
          role="alert"
          title={"Could not load " + itemNoun + "s"}
          description={loadError}
          action={
            <Button variant="outline" onClick={loadMenu}>
              Try again
            </Button>
          }
        />
      ) : (
        <>
          {isAdmin && (
            <MoreCatalogFilters
              value={filters}
              onChange={(value) => {
                setSelectedMenuIds([]);
                setFilters(value);
              }}
            />
          )}
          <div className="flex gap-2 overflow-x-auto pb-2">
            <button
              onClick={() => {
                setSelectedMenuIds([]);
                setSelectedCategory("all");
              }}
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
                onClick={() => {
                  setSelectedMenuIds([]);
                  setSelectedCategory(category.id);
                }}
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

          {isAdmin && filteredItems.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border"
                  checked={allVisibleSelected}
                  onChange={toggleSelectVisible}
                />
                Select visible ({filteredItems.length})
              </label>
              {selectedVisible.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">{selectedVisible.length} selected</span>
                  <Button variant="outline" size="sm" onClick={() => setSelectedMenuIds([])}>
                    Clear
                  </Button>
                  {!filters.archived && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setLabelSelection(selectedVisible)}
                    >
                      Print labels
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setBulkSelection({ items: selectedVisible })}>
                    {filters.archived ? "Restore selected" : "Bulk actions"}
                  </Button>
                </div>
              )}
            </div>
          )}
          {labelSelection.length > 0 && (
            <ProductLabelsDialog
              selected={labelSelection}
              language={language}
              onClose={() => setLabelSelection([])}
              onCatalog={setMenuItems}
            />
          )}
          {bulkSelection && (
            <CatalogBulkDialog
              selected={bulkSelection.items}
              archive={bulkSelection.archive}
              categories={categories}
              onClose={() => setBulkSelection(undefined)}
              onRefresh={loadMenu}
            />
          )}

          {filteredItems.length === 0 && (menuItems.length > 0 || filters.archived) ? (
            <EmptyState
              title="No matches"
              description="Try a different search or clear the filters."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setFilters(defaultFilters);
                    setSelectedCategory("all");
                    setSearchQuery("");
                    setStockFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : filteredItems.length === 0 ? (
            <EmptyState
              title={"No " + itemNoun + "s"}
              description={isAdmin ? "Add your first " + itemNoun + " to get started." : undefined}
              action={
                isAdmin && (
                  <button
                    onClick={openCreate}
                    className="mt-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
                  >
                    Add {itemLabel}
                  </button>
                )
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
                const category = categoryMap.get(item.categoryId) ?? item.category;
                const categoryLabel =
                  category?.isActive === false
                    ? category.nameEn + " · Archived category, hidden from checkout"
                    : (category?.nameEn ?? "Uncategorized");
                const stockDisplay = getStockDisplay(item);
                const isSelected = selected.has(item.id);
                if (item.isActive === false)
                  return (
                    <label
                      key={item.id}
                      className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleMenuSelection(item.id)}
                        aria-label={"Select " + item.nameEn}
                      />
                      <span className="min-w-0 break-words">
                        <strong>{getDisplayName(item)}</strong>
                        <span className="block text-muted-foreground">
                          {[
                            item.category?.nameEn ?? category?.nameEn,
                            item.sku,
                            formatCurrency(item.price),
                            "Archived",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </label>
                  );
                if (viewMode === "list") {
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-4 shadow-sm ${
                        isSelected ? "border-primary bg-primary/5" : "border-border bg-card"
                      }`}
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                        {isAdmin && (
                          <label className="flex items-center gap-2 text-sm font-medium lg:self-center">
                            <input
                              type="checkbox"
                              className="h-4 w-4 rounded border-border"
                              checked={isSelected}
                              onChange={() => toggleMenuSelection(item.id)}
                              aria-label={`Select ${item.nameEn}`}
                            />
                          </label>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <h4 className="truncate">{getDisplayName(item)}</h4>
                            <span className="font-semibold text-primary">
                              {formatCurrency(item.price)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {categoryLabel}
                            {item.sku && (
                              <span className="block break-all font-mono">{item.sku}</span>
                            )}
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
                          {isAdmin && productActions(item)}
                          <button
                            disabled={!isAdmin}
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

                        {isAdmin && (
                          <div className="flex gap-2 lg:w-44">
                            <button
                              onClick={() => openEdit(item)}
                              className="flex-1 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary hover:bg-primary/20"
                            >
                              <Edit className="mr-1 inline h-4 w-4" />
                              Edit
                            </button>
                            <button
                              onClick={() =>
                                item.isDailyItem
                                  ? setConfirmDelete(item)
                                  : setBulkSelection({ items: [item], archive: true })
                              }
                              className="flex-1 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive hover:bg-destructive/20"
                            >
                              <Trash2 className="mr-1 inline h-4 w-4" />
                              {item.isDailyItem ? "Delete" : "Archive"}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }
                return (
                  <div
                    key={item.id}
                    className={`overflow-hidden rounded-xl border shadow-sm ${
                      isSelected ? "border-primary bg-primary/5" : "border-border bg-card"
                    }`}
                  >
                    <div className="p-3 pb-0">
                      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl bg-muted">
                        {isAdmin && (
                          <label className="absolute left-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card/95 shadow-sm">
                            <input
                              type="checkbox"
                              className="h-4 w-4 rounded border-border"
                              checked={isSelected}
                              onChange={() => toggleMenuSelection(item.id)}
                              aria-label={`Select ${item.nameEn}`}
                            />
                          </label>
                        )}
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
                          <span className="text-sm text-primary">{formatCurrency(item.price)}</span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {categoryLabel}
                          {item.sku && (
                            <span className="block break-all font-mono">{item.sku}</span>
                          )}
                        </p>
                        <div
                          className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${stockDisplay.className}`}
                        >
                          {stockDisplay.label}
                        </div>
                        {isAdmin && productActions(item)}
                      </div>

                      <button
                        disabled={!isAdmin}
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

                      {isAdmin && (
                        <div className="flex gap-2">
                          <button
                            onClick={() => openEdit(item)}
                            className="flex-1 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary hover:bg-primary/20"
                          >
                            <Edit className="mr-1 inline h-4 w-4" />
                            Edit
                          </button>
                          <button
                            onClick={() =>
                              item.isDailyItem
                                ? setConfirmDelete(item)
                                : setBulkSelection({ items: [item], archive: true })
                            }
                            className="flex-1 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive hover:bg-destructive/20"
                          >
                            <Trash2 className="mr-1 inline h-4 w-4" />
                            {item.isDailyItem ? "Delete" : "Archive"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {receiving && (
        <ReceiveStockDialog
          item={receiving}
          name={getDisplayName(receiving)}
          onClose={() => setReceiving(null)}
          onSaved={(updated) => {
            setMenuItems((items) =>
              items.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
            );
            setReceiving(null);
          }}
        />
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
                {variantSource ? "Add variant" : (editingItem ? "Edit " : "Add ") + itemLabel}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                disabled={isSavingMenu}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                aria-label="Close item form"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto max-h-[calc(90vh-72px)]">
              <fieldset disabled={isSavingMenu} className="min-w-0 space-y-3">
                {variantSource ? (
                  <div className="rounded-lg bg-muted p-3 text-sm">
                    <p className="font-medium break-words">New variant of {variantSource}</p>
                    <p className="mt-1 text-muted-foreground">
                      Enter a new SKU, size or color, and stock counts. The original item stays
                      unchanged.
                    </p>
                  </div>
                ) : (
                  !editingItem && (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 p-3">
                      <div className="min-w-40 flex-1 text-sm">
                        <p className="font-medium">Selling a stocked product?</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Enable stock tracking and turn off kitchen tickets and box fees for this
                          item.
                        </p>
                      </div>
                      {formValues.hasStockTracking &&
                      !formValues.codes.sendToKitchen &&
                      !formValues.boxFeeEnabled ? (
                        <span role="status" className="text-sm font-medium text-primary">
                          Product settings applied
                        </span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setFormValues(stockedProduct)}
                        >
                          Use product settings
                        </Button>
                      )}
                    </div>
                  )
                )}
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label htmlFor="catalog-nameEn" className="text-sm font-medium">
                      Name (English) *
                    </label>
                    <input
                      id="catalog-nameEn"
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
                    <label htmlFor="catalog-nameTh" className="text-sm font-medium">
                      Name (Thai)
                    </label>
                    <input
                      id="catalog-nameTh"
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
                    <label htmlFor="catalog-nameMy" className="text-sm font-medium">
                      Name (Burmese)
                    </label>
                    <input
                      id="catalog-nameMy"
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
                    <label htmlFor="catalog-price" className="text-sm font-medium">
                      Price ({CURRENCY_CODE}) *
                    </label>
                    <input
                      id="catalog-price"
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
                        aria-label="Apply box fee"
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
                          aria-label="Box fee amount"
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
                          Applied to takeaway and delivery orders.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="catalog-categoryId" className="text-sm font-medium">
                    Category *
                  </label>
                  <select
                    id="catalog-categoryId"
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

                <CatalogProductFields
                  formValues={formValues}
                  setFormValues={setFormValues}
                  editingItem={editingItem}
                  variant={!!variantSource}
                />

                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label htmlFor="catalog-descriptionEn" className="text-sm font-medium">
                      Description (English)
                    </label>
                    <textarea
                      id="catalog-descriptionEn"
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
                    <label htmlFor="catalog-descriptionTh" className="text-sm font-medium">
                      Description (Thai)
                    </label>
                    <textarea
                      id="catalog-descriptionTh"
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
                  <label htmlFor="catalog-descriptionMy" className="text-sm font-medium">
                    Description (Burmese)
                  </label>
                  <textarea
                    id="catalog-descriptionMy"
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
                    accept={IMAGE_ACCEPT}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      const issue = file && imageIssue(file);
                      if (issue) {
                        event.target.value = "";
                        toast.error(issue);
                      }
                      setImageFile(issue ? null : (file ?? null));
                    }}
                  />
                  {imagePreview && (
                    <BrandImage
                      src={imagePreview}
                      alt="Preview"
                      className="mt-3 h-32 w-full rounded-lg object-cover"
                    />
                  )}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {IMAGE_GUIDANCE} Large JPEG photos can be resized before upload.
                  </p>
                </div>

                <details
                  open={
                    formValues.allowAddOns ||
                    formValues.allowModifiers ||
                    formValues.codes.sendToKitchen
                  }
                  className="rounded-lg border border-border p-3"
                >
                  <summary className="cursor-pointer text-sm font-semibold">
                    Add-ons and modifiers
                  </summary>
                  <div className="mt-3 space-y-3">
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
                          options={modifierGroups
                            .filter((group) => group.isActive)
                            .map((group) => ({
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
                </details>
              </fieldset>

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
        title={"Delete daily " + itemNoun + "?"}
        description="This also deletes the linked option. To keep both, select the item and choose Archive under Bulk actions."
        confirmText="Delete"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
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
                  <h4 className="text-sm font-medium text-amber-900 dark:text-amber-100 mb-2">
                    Item Names
                  </h4>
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
                  <h4 className="text-sm font-medium text-emerald-900 dark:text-emerald-100 mb-2">
                    Pricing
                  </h4>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className="text-sm font-medium">Main price ({CURRENCY_CODE}) *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                        value={dailyItemFormValues.mainPrice || ""}
                        onChange={(e) =>
                          setDailyItemFormValues((prev) => ({
                            ...prev,
                            mainPrice: e.target.value === "" ? 0 : Number(e.target.value),
                          }))
                        }
                        placeholder="0.00"
                      />
                      {dailyItemErrors.mainPrice && (
                        <p className="mt-1 text-xs text-destructive">{dailyItemErrors.mainPrice}</p>
                      )}
                    </div>
                    <div>
                      <label className="text-sm font-medium">
                        Add-on Price ({CURRENCY_CODE}) *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                        value={dailyItemFormValues.addOnPrice || ""}
                        onChange={(e) =>
                          setDailyItemFormValues((prev) => ({
                            ...prev,
                            addOnPrice: e.target.value === "" ? 0 : Number(e.target.value),
                          }))
                        }
                        placeholder="0.00"
                      />
                      {dailyItemErrors.addOnPrice && (
                        <p className="mt-1 text-xs text-destructive">
                          {dailyItemErrors.addOnPrice}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Category & Modifier Group Section */}
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:bg-blue-950 dark:border-blue-800">
                  <h4 className="text-sm font-medium text-blue-900 dark:text-blue-100 mb-2">
                    Item & add-on settings
                  </h4>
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
                        <p className="mt-1 text-xs text-destructive">
                          {dailyItemErrors.categoryId}
                        </p>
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
                        {modifierGroups
                          .filter((g) => g.isActive)
                          .map((group) => (
                            <option key={group.id} value={group.id}>
                              {getDisplayName(group)}
                            </option>
                          ))}
                      </select>
                      {dailyItemErrors.modifierGroupId && (
                        <p className="mt-1 text-xs text-destructive">
                          {dailyItemErrors.modifierGroupId}
                        </p>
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
