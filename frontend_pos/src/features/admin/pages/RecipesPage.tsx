import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  createRecipe,
  deleteRecipe,
  getRecipeByMenuId,
  updateRecipe,
} from "../../../api/recipeApi";
import { listMenuAdmin } from "../../../api/menuApi";
import { listInventory } from "../../../api/inventoryApi";
import type { InventoryItem, MenuItem } from "../../../types/domain";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { getErrorMessage } from "../../../utils/errors";

interface RecipeRow {
  ingredientId: string;
  quantity: string;
}

export const RecipesPage = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [ingredients, setIngredients] = useState<InventoryItem[]>([]);
  const [selectedMenuId, setSelectedMenuId] = useState("");
  const [recipeRows, setRecipeRows] = useState<RecipeRow[]>([]);
  const [hasRecipe, setHasRecipe] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      setLoading(true);
      try {
        const [menuData, ingredientData] = await Promise.all([
          listMenuAdmin(),
          listInventory(),
        ]);

        if (!isMounted) return;
        setMenuItems((menuData ?? []).filter((item) => item.isActive !== false));
        setIngredients(ingredientData ?? []);
      } catch (error) {
        if (!isMounted) return;
        setMenuItems([]);
        setIngredients([]);
        toast.error(getErrorMessage(error, "Unable to load recipes data"));
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedMenuId) {
      setRecipeRows([]);
      setHasRecipe(false);
      return;
    }

    const loadRecipe = async () => {
      try {
        const data = await getRecipeByMenuId(selectedMenuId);
        const rows = (data.ingredients ?? []).map((item) => ({
          ingredientId: String(item.ingredientId),
          quantity: String(item.quantity),
        }));
        setRecipeRows(rows);
        setHasRecipe(rows.length > 0);
      } catch {
        setRecipeRows([]);
        setHasRecipe(false);
      }
    };

    void loadRecipe();
  }, [selectedMenuId]);

  const menuOptions = useMemo(
    () => [...menuItems].sort((a, b) => a.nameEn.localeCompare(b.nameEn)),
    [menuItems],
  );

  const ingredientOptions = useMemo(
    () => [...ingredients].sort((a, b) => a.name.localeCompare(b.name)),
    [ingredients],
  );

  const handleAddRow = () => {
    setRecipeRows((prev) => [...prev, { ingredientId: "", quantity: "" }]);
  };

  const handleRemoveRow = (index: number) => {
    setRecipeRows((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSave = async () => {
    if (!selectedMenuId) {
      toast.error("Select a menu item first");
      return;
    }

    const normalized = recipeRows
      .map((row) => ({
        ingredientId: Number(row.ingredientId),
        quantity: Number(row.quantity),
      }))
      .filter((row) => Number.isFinite(row.ingredientId) && row.ingredientId > 0);

    if (normalized.length === 0) {
      toast.error("Add at least one ingredient");
      return;
    }

    if (normalized.some((row) => !Number.isFinite(row.quantity) || row.quantity <= 0)) {
      toast.error("Quantity must be greater than 0");
      return;
    }

    const ids = normalized.map((row) => row.ingredientId);
    if (new Set(ids).size !== ids.length) {
      toast.error("Duplicate ingredients are not allowed");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        menuId: selectedMenuId,
        ingredients: normalized.map((row) => ({
          ingredientId: row.ingredientId,
          quantity: row.quantity,
        })),
      };

      if (hasRecipe) {
        await updateRecipe(selectedMenuId, payload);
        toast.success("Recipe updated");
      } else {
        await createRecipe(payload);
        toast.success("Recipe created");
      }
      setHasRecipe(true);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save recipe"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedMenuId) return;
    setSaving(true);
    try {
      await deleteRecipe(selectedMenuId);
      setRecipeRows([]);
      setHasRecipe(false);
      toast.success("Recipe deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete recipe"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2>Recipe Management</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Map menu items to inventory ingredients for future automation
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
              <div>
                <label className="text-sm">Menu Item</label>
                <select
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                  value={selectedMenuId}
                  onChange={(event) => setSelectedMenuId(event.target.value)}
                >
                  <option value="">Select menu item</option>
                  {menuOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="w-full rounded-lg bg-muted px-4 py-2 text-foreground"
                  disabled={!selectedMenuId}
                >
                  Add Ingredient
                </button>
              </div>
            </div>
          </div>

          {selectedMenuId ? (
            <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
              {recipeRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No ingredients yet. Add rows to define the recipe.
                </p>
              ) : (
                <div className="space-y-3">
                  {recipeRows.map((row, index) => (
                    <div
                      key={`${row.ingredientId}-${index}`}
                      className="grid gap-3 md:grid-cols-[minmax(0,1fr)_140px_90px]"
                    >
                      <select
                        className="rounded-lg border border-border bg-input-background px-3 py-2"
                        value={row.ingredientId}
                        onChange={(event) =>
                          setRecipeRows((prev) =>
                            prev.map((item, idx) =>
                              idx === index
                                ? { ...item, ingredientId: event.target.value }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="">Select ingredient</option>
                        {ingredientOptions.map((item) => (
                          <option key={item.id} value={String(item.id)}>
                            {item.name} ({item.unit})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0"
                        className="rounded-lg border border-border bg-input-background px-3 py-2"
                        placeholder="Quantity"
                        value={row.quantity}
                        onChange={(event) =>
                          setRecipeRows((prev) =>
                            prev.map((item, idx) =>
                              idx === index
                                ? { ...item, quantity: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(index)}
                        className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSave}
                  className="rounded-lg bg-primary px-4 py-2 text-primary-foreground"
                  disabled={saving}
                >
                  {saving ? "Saving..." : hasRecipe ? "Update Recipe" : "Create Recipe"}
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  className="rounded-lg bg-muted px-4 py-2 text-foreground"
                  disabled={!hasRecipe || saving}
                >
                  Delete Recipe
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
