import { useAuthStore } from "../../../stores/authStore";
import { Edit, Eye, EyeOff, GripVertical, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  assignAddOnsToMenuItem,
  createAddOn,
  deleteAddOn,
  getMenuItemAddOns,
  listAddOns,
  updateAddOn,
} from "../../../api/addonApi";
import { listMenu, listMenuAdmin, updateMenu } from "../../../api/menuApi";
import {
  assignModifierGroupsToMenuItem,
  createModifierGroup,
  createModifierOption,
  deleteModifierGroup,
  deleteModifierOption,
  getMenuItemModifiers,
  listModifierGroups,
  type MenuModifierAssignmentPayload,
  updateModifierGroup,
  updateModifierOption,
} from "../../../api/modifierApi";
import type {
  AddOn,
  MenuItem,
  MenuItemModifierAssignment,
  ModifierGroup,
  ModifierOption,
} from "../../../types/domain";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { CURRENCY_CODE, formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { useLanguage } from "../../../contexts/LanguageContext";

type TabKey = "addons" | "modifiers" | "assignments";

interface AddOnFormValues {
  nameEn: string;
  nameMy: string;
  nameTh: string;
  price: string;
}

interface ModifierGroupFormValues {
  nameEn: string;
  nameMy: string;
  nameTh: string;
}

interface ModifierOptionFormValues {
  nameEn: string;
  nameMy: string;
  nameTh: string;
  extraPrice: string;
}

interface AssignmentConfigFormValues {
  minSelection: number;
  maxSelection: number;
  defaultModifierOptionId: string | null;
}

const emptyAddOnForm: AddOnFormValues = {
  nameEn: "",
  nameMy: "",
  nameTh: "",
  price: "",
};

const emptyModifierGroupForm: ModifierGroupFormValues = {
  nameEn: "",
  nameMy: "",
  nameTh: "",
};

const emptyModifierOptionForm: ModifierOptionFormValues = {
  nameEn: "",
  nameMy: "",
  nameTh: "",
  extraPrice: "",
};

const getLocalizedName = (
  value: { nameEn?: string; nameMy?: string; nameTh?: string },
  language: "EN" | "TH" | "MM",
) => {
  if (language === "TH") return value.nameTh || value.nameEn || value.nameMy || "";
  if (language === "MM") return value.nameMy || value.nameEn || value.nameTh || "";
  return value.nameEn || value.nameMy || value.nameTh || "";
};

export function CustomizationsPage() {
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  return <CustomizationsView key={String(isAdmin)} isAdmin={isAdmin} />;
}

function CustomizationsView({ isAdmin }: { isAdmin: boolean }) {
  const { language } = useLanguage();
  const [activeTab, setActiveTab] = useState<TabKey>("addons");
  const [loading, setLoading] = useState(true);
  const [addOns, setAddOns] = useState<AddOn[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroup[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [selectedMenuId, setSelectedMenuId] = useState("");
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [selectedModifierGroupIds, setSelectedModifierGroupIds] = useState<string[]>([]);
  const [modifierAssignmentConfigs, setModifierAssignmentConfigs] = useState<
    Record<string, AssignmentConfigFormValues>
  >({});
  const [assignmentLoading, setAssignmentLoading] = useState(false);

  const [showAddOnForm, setShowAddOnForm] = useState(false);
  const [editingAddOn, setEditingAddOn] = useState<AddOn | null>(null);
  const [addOnForm, setAddOnForm] = useState<AddOnFormValues>(emptyAddOnForm);
  const [deleteAddOnTarget, setDeleteAddOnTarget] = useState<AddOn | null>(null);

  const [showGroupForm, setShowGroupForm] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ModifierGroup | null>(null);
  const [groupForm, setGroupForm] = useState<ModifierGroupFormValues>(emptyModifierGroupForm);
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<ModifierGroup | null>(null);

  const [showOptionForm, setShowOptionForm] = useState(false);
  const [optionGroup, setOptionGroup] = useState<ModifierGroup | null>(null);
  const [editingOption, setEditingOption] = useState<ModifierOption | null>(null);
  const [optionForm, setOptionForm] = useState<ModifierOptionFormValues>(emptyModifierOptionForm);
  const [deleteOptionTarget, setDeleteOptionTarget] = useState<ModifierOption | null>(null);
  const [draggingOptionId, setDraggingOptionId] = useState<string | null>(null);

  const overlayOpen = showAddOnForm || showGroupForm || showOptionForm;

  useEffect(() => {
    document.body.style.overflow = overlayOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [overlayOpen]);

  const selectedMenuItem = useMemo(
    () => menuItems.find((item) => item.id === selectedMenuId) ?? null,
    [menuItems, selectedMenuId],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [addOnData, modifierData, menuData] = await Promise.all([
        listAddOns(),
        listModifierGroups(true),
        isAdmin ? listMenuAdmin() : listMenu(),
      ]);
      setAddOns(addOnData ?? []);
      setModifierGroups(modifierData ?? []);
      setMenuItems(menuData ?? []);
      setSelectedMenuId((current) => current || menuData?.[0]?.id || "");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to load customizations"));
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const loadAssignments = async () => {
      if (!selectedMenuId) {
        setSelectedAddOnIds([]);
        setSelectedModifierGroupIds([]);
        setModifierAssignmentConfigs({});
        return;
      }

      setAssignmentLoading(true);
      try {
        const [menuAddOns, menuModifiers] = await Promise.all([
          getMenuItemAddOns(selectedMenuId),
          getMenuItemModifiers(selectedMenuId, true),
        ]);
        setSelectedAddOnIds((menuAddOns ?? []).map((item) => item.addOnId));
        const assignments = (menuModifiers ?? []) as MenuItemModifierAssignment[];
        setSelectedModifierGroupIds(assignments.map((item) => item.modifierGroupId));
        setModifierAssignmentConfigs(
          assignments.reduce<Record<string, AssignmentConfigFormValues>>((acc, assignment) => {
            acc[assignment.modifierGroupId] = {
              minSelection: Number(assignment.minSelection ?? 0),
              maxSelection: Number(assignment.maxSelection ?? 1),
              defaultModifierOptionId: assignment.defaultModifierOptionId ?? null,
            };
            return acc;
          }, {}),
        );
      } catch (error) {
        setSelectedAddOnIds([]);
        setSelectedModifierGroupIds([]);
        setModifierAssignmentConfigs({});
        toast.error(getErrorMessage(error, "Unable to load menu assignments"));
      } finally {
        setAssignmentLoading(false);
      }
    };

    loadAssignments();
  }, [selectedMenuId]);

  const openAddOnCreate = () => {
    setEditingAddOn(null);
    setAddOnForm(emptyAddOnForm);
    setShowAddOnForm(true);
  };

  const openAddOnEdit = (addOn: AddOn) => {
    setEditingAddOn(addOn);
    setAddOnForm({
      nameEn: addOn.nameEn,
      nameMy: addOn.nameMy,
      nameTh: addOn.nameTh,
      price: String(addOn.price),
    });
    setShowAddOnForm(true);
  };

  const saveAddOn = async () => {
    if (!addOnForm.nameEn.trim()) {
      toast.error("Add-on English name is required");
      return;
    }
    if (!addOnForm.price || Number(addOnForm.price) <= 0) {
      toast.error("Add-on price must be greater than 0");
      return;
    }

    try {
      const payload = {
        nameEn: addOnForm.nameEn,
        nameMy: addOnForm.nameMy.trim() || undefined,
        nameTh: addOnForm.nameTh.trim() || undefined,
        price: Number(addOnForm.price),
      };
      if (editingAddOn) {
        const updated = await updateAddOn(editingAddOn.id, payload);
        setAddOns((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        toast.success("Add-on updated");
      } else {
        const created = await createAddOn(payload);
        setAddOns((prev) => [...prev, created]);
        toast.success("Add-on created");
      }
      setShowAddOnForm(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save add-on"));
    }
  };

  const confirmDeleteAddOn = async () => {
    if (!deleteAddOnTarget) return;
    try {
      await deleteAddOn(deleteAddOnTarget.id);
      setAddOns((prev) => prev.filter((item) => item.id !== deleteAddOnTarget.id));
      setSelectedAddOnIds((prev) => prev.filter((id) => id !== deleteAddOnTarget.id));
      toast.success("Add-on deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete add-on"));
    } finally {
      setDeleteAddOnTarget(null);
    }
  };

  const openGroupCreate = () => {
    setEditingGroup(null);
    setGroupForm(emptyModifierGroupForm);
    setShowGroupForm(true);
  };

  const openGroupEdit = (group: ModifierGroup) => {
    setEditingGroup(group);
    setGroupForm({
      nameEn: group.nameEn,
      nameMy: group.nameMy,
      nameTh: group.nameTh,
    });
    setShowGroupForm(true);
  };

  const saveGroup = async () => {
    if (!groupForm.nameEn.trim()) {
      toast.error("Modifier group English name is required");
      return;
    }

    try {
      const payload = {
        nameEn: groupForm.nameEn,
        nameMy: groupForm.nameMy.trim() || undefined,
        nameTh: groupForm.nameTh.trim() || undefined,
      };

      if (editingGroup) {
        const updated = await updateModifierGroup(editingGroup.id, payload);
        setModifierGroups((prev) =>
          prev.map((group) =>
            group.id === updated.id ? { ...updated, options: group.options ?? [] } : group,
          ),
        );
        toast.success("Modifier group updated");
      } else {
        const created = await createModifierGroup(payload);
        setModifierGroups((prev) => [...prev, { ...created, options: [] }]);
        toast.success("Modifier group created");
      }
      setShowGroupForm(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save modifier group"));
    }
  };

  const confirmDeleteGroup = async () => {
    if (!deleteGroupTarget) return;
    try {
      await deleteModifierGroup(deleteGroupTarget.id);
      setModifierGroups((prev) => prev.filter((group) => group.id !== deleteGroupTarget.id));
      setSelectedModifierGroupIds((prev) => prev.filter((id) => id !== deleteGroupTarget.id));
      toast.success("Modifier group deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete modifier group"));
    } finally {
      setDeleteGroupTarget(null);
    }
  };

  const toggleGroupActive = async (group: ModifierGroup) => {
    try {
      const updated = await updateModifierGroup(group.id, {
        nameEn: group.nameEn,
        nameMy: group.nameMy,
        nameTh: group.nameTh,
        isActive: !group.isActive,
      });
      setModifierGroups((prev) =>
        prev.map((item) =>
          item.id === updated.id ? { ...updated, options: item.options ?? [] } : item,
        ),
      );
      toast.success(updated.isActive ? "Modifier group enabled" : "Modifier group disabled");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update modifier group"));
    }
  };

  const openOptionCreate = (group: ModifierGroup) => {
    setOptionGroup(group);
    setEditingOption(null);
    setOptionForm(emptyModifierOptionForm);
    setShowOptionForm(true);
  };

  const openOptionEdit = (group: ModifierGroup, option: ModifierOption) => {
    setOptionGroup(group);
    setEditingOption(option);
    setOptionForm({
      nameEn: option.nameEn,
      nameMy: option.nameMy,
      nameTh: option.nameTh,
      extraPrice: String(option.extraPrice ?? 0),
    });
    setShowOptionForm(true);
  };

  const saveOption = async () => {
    if (!optionGroup) return;
    if (!optionForm.nameEn.trim()) {
      toast.error("Option English name is required");
      return;
    }

    try {
      const payload = {
        nameEn: optionForm.nameEn,
        nameMy: optionForm.nameMy.trim() || undefined,
        nameTh: optionForm.nameTh.trim() || undefined,
        extraPrice: Number(optionForm.extraPrice || 0),
      };
      const saved = editingOption
        ? await updateModifierOption(editingOption.id, payload)
        : await createModifierOption(optionGroup.id, payload);
      setModifierGroups((prev) =>
        prev.map((group) => {
          if (group.id !== optionGroup.id) return group;
          const existingOptions = group.options ?? [];
          return {
            ...group,
            options: editingOption
              ? existingOptions.map((option) => (option.id === saved.id ? saved : option))
              : [...existingOptions, saved],
          };
        }),
      );
      toast.success(editingOption ? "Option updated" : "Option created");
      setShowOptionForm(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save option"));
    }
  };

  const confirmDeleteOption = async () => {
    if (!deleteOptionTarget) return;
    try {
      await deleteModifierOption(deleteOptionTarget.id);
      setModifierGroups((prev) =>
        prev.map((group) => ({
          ...group,
          options: (group.options ?? []).filter((option) => option.id !== deleteOptionTarget.id),
        })),
      );
      toast.success("Option deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to delete option"));
    } finally {
      setDeleteOptionTarget(null);
    }
  };

  const toggleOptionActive = async (groupId: string, option: ModifierOption) => {
    try {
      const updated = await updateModifierOption(option.id, {
        isActive: !option.isActive,
      });
      setModifierGroups((prev) =>
        prev.map((group) => {
          if (group.id !== groupId) return group;
          return {
            ...group,
            options: (group.options ?? []).map((item) => (item.id === updated.id ? updated : item)),
          };
        }),
      );
      toast.success(updated.isActive ? "Option enabled" : "Option disabled");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update option"));
    }
  };

  const reorderOptions = (options: ModifierOption[], sourceId: string, targetId: string) => {
    const nextOptions = [...options];
    const sourceIndex = nextOptions.findIndex((option) => option.id === sourceId);
    const targetIndex = nextOptions.findIndex((option) => option.id === targetId);

    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
      return nextOptions;
    }

    const [movedOption] = nextOptions.splice(sourceIndex, 1);
    nextOptions.splice(targetIndex, 0, movedOption);
    return nextOptions;
  };

  const saveOptionOrder = async (groupId: string, nextOptions: ModifierOption[]) => {
    const previousGroups = modifierGroups;

    setModifierGroups((current) =>
      current.map((group) => (group.id === groupId ? { ...group, options: nextOptions } : group)),
    );

    try {
      await Promise.all(
        nextOptions.map((option, index) => updateModifierOption(option.id, { orderIndex: index })),
      );
      toast.success("Option order updated");
    } catch (error) {
      setModifierGroups(previousGroups);
      toast.error(getErrorMessage(error, "Unable to reorder options"));
    } finally {
      setDraggingOptionId(null);
    }
  };

  const handleOptionDrop = (groupId: string, sourceId: string, targetId: string) => {
    if (sourceId === targetId) {
      setDraggingOptionId(null);
      return;
    }

    const currentGroup = modifierGroups.find((group) => group.id === groupId);
    if (!currentGroup) return;

    const nextOptions = reorderOptions(currentGroup.options ?? [], sourceId, targetId);
    void saveOptionOrder(groupId, nextOptions);
  };

  const toggleSelection = (id: string, values: string[], setValues: (ids: string[]) => void) => {
    setValues(values.includes(id) ? values.filter((item) => item !== id) : [...values, id]);
  };

  const getAssignmentConfig = (modifierGroupId: string): AssignmentConfigFormValues => {
    return (
      modifierAssignmentConfigs[modifierGroupId] ?? {
        minSelection: 0,
        maxSelection: 1,
        defaultModifierOptionId: null,
      }
    );
  };

  const updateAssignmentConfig = (
    modifierGroupId: string,
    patch: Partial<AssignmentConfigFormValues>,
  ) => {
    setModifierAssignmentConfigs((prev) => {
      const current = prev[modifierGroupId] ?? {
        minSelection: 0,
        maxSelection: 1,
        defaultModifierOptionId: null,
      };
      return {
        ...prev,
        [modifierGroupId]: {
          ...current,
          ...patch,
        },
      };
    });
  };

  const toggleModifierGroupSelection = (modifierGroupId: string) => {
    const isSelected = selectedModifierGroupIds.includes(modifierGroupId);
    if (isSelected) {
      setSelectedModifierGroupIds((prev) => prev.filter((id) => id !== modifierGroupId));
      return;
    }

    setSelectedModifierGroupIds((prev) => [...prev, modifierGroupId]);
    if (!modifierAssignmentConfigs[modifierGroupId]) {
      updateAssignmentConfig(modifierGroupId, {
        minSelection: 0,
        maxSelection: 1,
        defaultModifierOptionId: null,
      });
    }
  };

  const saveAssignments = async () => {
    if (!selectedMenuItem) return;

    setAssignmentLoading(true);
    try {
      const shouldEnableAddOns = selectedAddOnIds.length > 0 || selectedMenuItem.allowAddOns;
      const shouldEnableModifiers =
        selectedModifierGroupIds.length > 0 || selectedMenuItem.allowModifiers;

      if (
        shouldEnableAddOns !== selectedMenuItem.allowAddOns ||
        shouldEnableModifiers !== selectedMenuItem.allowModifiers
      ) {
        await updateMenu(selectedMenuItem.id, {
          categoryId: selectedMenuItem.categoryId,
          nameEn: selectedMenuItem.nameEn,
          nameMy: selectedMenuItem.nameMy,
          nameTh: selectedMenuItem.nameTh,
          descriptionEn: selectedMenuItem.descriptionEn,
          descriptionMy: selectedMenuItem.descriptionMy,
          descriptionTh: selectedMenuItem.descriptionTh,
          price: Number(selectedMenuItem.price),
          imageUrl: selectedMenuItem.imageUrl,
          isAvailable: selectedMenuItem.isAvailable,
          allowAddOns: shouldEnableAddOns,
          allowModifiers: shouldEnableModifiers,
        });
      }

      if (shouldEnableAddOns) {
        await assignAddOnsToMenuItem(selectedMenuItem.id, selectedAddOnIds);
      }

      const assignments: MenuModifierAssignmentPayload[] = selectedModifierGroupIds.map(
        (modifierGroupId) => {
          const config = getAssignmentConfig(modifierGroupId);
          return {
            modifierGroupId,
            minSelection: Number(config.minSelection ?? 0),
            maxSelection: Number(config.maxSelection ?? 1),
            defaultModifierOptionId: config.defaultModifierOptionId ?? null,
          };
        },
      );

      for (const assignment of assignments) {
        if (assignment.minSelection! < 0) {
          throw new Error("Minimum selection cannot be negative");
        }
        if ((assignment.maxSelection ?? 0) < (assignment.minSelection ?? 0)) {
          throw new Error("Maximum selection must be greater than or equal to minimum selection");
        }
        if (assignment.defaultModifierOptionId && (assignment.maxSelection ?? 0) < 1) {
          throw new Error("Default option requires max selection to be at least 1");
        }
      }

      if (shouldEnableModifiers) {
        await assignModifierGroupsToMenuItem(
          selectedMenuItem.id,
          selectedModifierGroupIds,
          assignments,
        );
      }

      const refreshedMenu = await listMenuAdmin();
      setMenuItems(refreshedMenu ?? []);
      toast.success("Menu customizations assigned");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save assignments"));
    } finally {
      setAssignmentLoading(false);
    }
  };

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "addons", label: "Add-ons" },
    { key: "modifiers", label: "Modifiers" },
    { key: "assignments", label: "Menu Assignment" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Customizations</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {isAdmin ? "Manage" : "View"} add-ons, modifier choices, and item assignments
          </p>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`rounded-lg px-4 py-2 text-sm ${
              activeTab === tab.key
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card hover:bg-muted"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : (
        <>
          {activeTab === "addons" && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3>Add-ons</h3>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={openAddOnCreate}
                    className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
                  >
                    <Plus className="h-4 w-4" />
                    Add Add-on
                  </button>
                )}
              </div>
              {addOns.length === 0 ? (
                <EmptyState
                  title="No add-ons"
                  description={isAdmin ? "Create optional extras for your items." : undefined}
                />
              ) : (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {addOns.map((addOn) => (
                    <div key={addOn.id} className="rounded-xl border border-border bg-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h4>{getLocalizedName(addOn, language)}</h4>
                          <p className="text-xs text-muted-foreground">
                            {[addOn.nameTh, addOn.nameMy].filter(Boolean).join(" / ")}
                          </p>
                          <p className="mt-2 text-sm font-semibold text-primary">
                            {formatCurrency(Number(addOn.price))}
                          </p>
                        </div>
                        {isAdmin && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => openAddOnEdit(addOn)}
                              className="rounded-lg bg-primary/10 p-2 text-primary hover:bg-primary/20"
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteAddOnTarget(addOn)}
                              className="rounded-lg bg-destructive/10 p-2 text-destructive hover:bg-destructive/20"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === "modifiers" && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3>Modifier Groups</h3>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={openGroupCreate}
                    className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
                  >
                    <Plus className="h-4 w-4" />
                    Add Group
                  </button>
                )}
              </div>
              {modifierGroups.length === 0 ? (
                <EmptyState
                  title="No modifier groups"
                  description={isAdmin ? "Create groups of choices for your items." : undefined}
                />
              ) : (
                <div className="grid gap-4 xl:grid-cols-2">
                  {modifierGroups.map((group) => (
                    <div key={group.id} className="rounded-xl border border-border bg-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4>{getLocalizedName(group, language)}</h4>
                            {group.isActive === false && (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                Disabled
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {[group.nameTh, group.nameMy].filter(Boolean).join(" / ")}
                          </p>
                        </div>
                        {isAdmin && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => toggleGroupActive(group)}
                              className={`rounded-lg p-2 ${
                                group.isActive === false
                                  ? "bg-warning/10 text-warning hover:bg-warning/20"
                                  : "bg-success/10 text-success hover:bg-success/20"
                              }`}
                              title={group.isActive === false ? "Enable group" : "Disable group"}
                            >
                              {group.isActive === false ? (
                                <Eye className="h-4 w-4" />
                              ) : (
                                <EyeOff className="h-4 w-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openGroupEdit(group)}
                              className="rounded-lg bg-primary/10 p-2 text-primary hover:bg-primary/20"
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteGroupTarget(group)}
                              className="rounded-lg bg-destructive/10 p-2 text-destructive hover:bg-destructive/20"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="mt-4 space-y-2">
                        {(group.options ?? []).map((option) => (
                          <div
                            key={option.id}
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={() => {
                              if (isAdmin && draggingOptionId) {
                                handleOptionDrop(group.id, draggingOptionId, option.id);
                              }
                            }}
                            className={`flex items-center justify-between rounded-lg px-3 py-2 transition ${
                              option.isActive === false
                                ? "bg-muted/30 text-muted-foreground"
                                : "bg-muted/50"
                            } ${draggingOptionId === option.id ? "opacity-50" : ""}`}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              {isAdmin && (
                                <button
                                  type="button"
                                  draggable
                                  onDragStart={() => setDraggingOptionId(option.id)}
                                  onDragEnd={() => setDraggingOptionId(null)}
                                  className="rounded p-1 text-muted-foreground transition hover:bg-muted-foreground/10 hover:text-foreground active:cursor-grabbing"
                                  aria-label={`Reorder ${getLocalizedName(option, language)}`}
                                >
                                  <GripVertical className="h-4 w-4" />
                                </button>
                              )}
                              <div className="min-w-0">
                                <p className="text-sm font-medium">
                                  {getLocalizedName(option, language)}
                                  {option.isActive === false ? " (Disabled)" : ""}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {option.extraPrice
                                    ? `+ ${formatCurrency(Number(option.extraPrice))}`
                                    : "No extra price"}
                                </p>
                              </div>
                            </div>
                            {isAdmin && (
                              <div className="flex gap-1">
                                <button
                                  type="button"
                                  onClick={() => toggleOptionActive(group.id, option)}
                                  className={`rounded p-1 ${
                                    option.isActive === false
                                      ? "text-warning hover:bg-warning/20"
                                      : "text-success hover:bg-success/20"
                                  }`}
                                  title={
                                    option.isActive === false ? "Enable option" : "Disable option"
                                  }
                                >
                                  {option.isActive === false ? (
                                    <Eye className="h-3.5 w-3.5" />
                                  ) : (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openOptionEdit(group, option)}
                                  className="rounded p-1 text-primary hover:bg-primary/20"
                                >
                                  <Edit className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteOptionTarget(option)}
                                  className="rounded p-1 text-destructive hover:bg-destructive/20"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => openOptionCreate(group)}
                            className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/80"
                          >
                            <Plus className="h-4 w-4" />
                            Add Option
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === "assignments" && (
            <section className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
              <div className="rounded-xl border border-border bg-card p-4">
                <label className="text-sm">Menu Item</label>
                <select
                  value={selectedMenuId}
                  onChange={(event) => setSelectedMenuId(event.target.value)}
                  className="mt-2 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                >
                  {menuItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {getLocalizedName(item, language)}
                    </option>
                  ))}
                </select>
                {selectedMenuItem && (
                  <div className="mt-4 rounded-lg bg-muted/50 p-3 text-sm">
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
                      <span>{getLocalizedName(selectedMenuItem, language)}</span>
                    </div>
                    {isAdmin && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Add-ons and modifiers will be enabled automatically when assigned.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-card p-4">
                {assignmentLoading ? (
                  <Skeleton className="h-48" />
                ) : (
                  <fieldset disabled={!isAdmin} className="grid min-w-0 gap-6 lg:grid-cols-2">
                    <div>
                      <h4>Assign Add-ons</h4>
                      <div className="mt-3 space-y-2">
                        {addOns.map((addOn) => (
                          <label
                            key={addOn.id}
                            className="flex items-center justify-between rounded-lg border border-border p-3 text-sm"
                          >
                            <span>
                              <span className="block font-medium">
                                {getLocalizedName(addOn, language)}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {formatCurrency(Number(addOn.price))}
                              </span>
                            </span>
                            <input
                              type="checkbox"
                              checked={selectedAddOnIds.includes(addOn.id)}
                              onChange={() =>
                                toggleSelection(addOn.id, selectedAddOnIds, setSelectedAddOnIds)
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <h4>Assign Modifier Groups</h4>
                      <div className="mt-3 space-y-2">
                        {modifierGroups.map((group) => (
                          <div
                            key={group.id}
                            className="rounded-lg border border-border p-3 text-sm"
                          >
                            <label className="flex items-center justify-between">
                              <span>
                                <span className="block font-medium">
                                  {getLocalizedName(group, language)}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  {(group.options ?? []).length} options
                                </span>
                              </span>
                              <input
                                type="checkbox"
                                checked={selectedModifierGroupIds.includes(group.id)}
                                onChange={() => toggleModifierGroupSelection(group.id)}
                              />
                            </label>

                            {selectedModifierGroupIds.includes(group.id) && (
                              <div className="mt-3 grid gap-2 rounded-lg bg-muted/40 p-3">
                                <div className="grid grid-cols-2 gap-2">
                                  <label className="text-xs text-muted-foreground">
                                    Min Selection
                                    <input
                                      type="number"
                                      min={0}
                                      value={getAssignmentConfig(group.id).minSelection}
                                      onChange={(event) =>
                                        updateAssignmentConfig(group.id, {
                                          minSelection: Number(event.target.value || 0),
                                        })
                                      }
                                      className="mt-1 w-full rounded border border-border bg-input-background px-2 py-1 text-sm text-foreground"
                                    />
                                  </label>
                                  <label className="text-xs text-muted-foreground">
                                    Max Selection
                                    <input
                                      type="number"
                                      min={0}
                                      value={getAssignmentConfig(group.id).maxSelection}
                                      onChange={(event) =>
                                        updateAssignmentConfig(group.id, {
                                          maxSelection: Number(event.target.value || 0),
                                        })
                                      }
                                      className="mt-1 w-full rounded border border-border bg-input-background px-2 py-1 text-sm text-foreground"
                                    />
                                  </label>
                                </div>
                                <label className="text-xs text-muted-foreground">
                                  Default Option
                                  <select
                                    value={
                                      getAssignmentConfig(group.id).defaultModifierOptionId ?? ""
                                    }
                                    onChange={(event) =>
                                      updateAssignmentConfig(group.id, {
                                        defaultModifierOptionId: event.target.value || null,
                                      })
                                    }
                                    className="mt-1 w-full rounded border border-border bg-input-background px-2 py-1 text-sm text-foreground"
                                  >
                                    <option value="">None</option>
                                    {(group.options ?? [])
                                      .filter((option) => option.isActive !== false)
                                      .map((option) => (
                                        <option key={option.id} value={option.id}>
                                          {getLocalizedName(option, language)}
                                        </option>
                                      ))}
                                  </select>
                                </label>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                    {isAdmin && (
                      <div className="lg:col-span-2">
                        <button
                          type="button"
                          disabled={!selectedMenuItem || assignmentLoading}
                          onClick={saveAssignments}
                          className="w-full rounded-lg bg-primary px-4 py-3 text-primary-foreground disabled:opacity-60"
                        >
                          Save Assignments
                        </button>
                      </div>
                    )}
                  </fieldset>
                )}
              </div>
            </section>
          )}
        </>
      )}

      {showAddOnForm && (
        <FormModal
          title={editingAddOn ? "Edit Add-on" : "Add Add-on"}
          onCancel={() => setShowAddOnForm(false)}
          onSave={saveAddOn}
        >
          <NameFields values={addOnForm} setValues={setAddOnForm} />
          <div>
            <label className="text-sm">Price ({CURRENCY_CODE})</label>
            <input
              type="number"
              value={addOnForm.price}
              onChange={(event) => setAddOnForm((prev) => ({ ...prev, price: event.target.value }))}
              className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
            />
          </div>
        </FormModal>
      )}

      {showGroupForm && (
        <FormModal
          title={editingGroup ? "Edit Modifier Group" : "Add Modifier Group"}
          onCancel={() => setShowGroupForm(false)}
          onSave={saveGroup}
        >
          <NameFields values={groupForm} setValues={setGroupForm} />
        </FormModal>
      )}

      {showOptionForm && (
        <FormModal
          title={editingOption ? "Edit Modifier Option" : "Add Modifier Option"}
          onCancel={() => setShowOptionForm(false)}
          onSave={saveOption}
        >
          <NameFields values={optionForm} setValues={setOptionForm} />
          <div>
            <label className="text-sm">Extra Price ({CURRENCY_CODE})</label>
            <input
              type="number"
              value={optionForm.extraPrice}
              onChange={(event) =>
                setOptionForm((prev) => ({
                  ...prev,
                  extraPrice: event.target.value,
                }))
              }
              className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
            />
          </div>
        </FormModal>
      )}

      <ConfirmDialog
        open={!!deleteAddOnTarget}
        title="Delete add-on?"
        description="This add-on will be hidden from menu item customization."
        confirmText="Delete"
        onConfirm={confirmDeleteAddOn}
        onCancel={() => setDeleteAddOnTarget(null)}
      />
      <ConfirmDialog
        open={!!deleteGroupTarget}
        title="Delete modifier group?"
        description="This group and its options will be hidden from customer selection."
        confirmText="Delete"
        onConfirm={confirmDeleteGroup}
        onCancel={() => setDeleteGroupTarget(null)}
      />
      <ConfirmDialog
        open={!!deleteOptionTarget}
        title="Delete modifier option?"
        description="This option will be hidden from customer selection."
        confirmText="Delete"
        onConfirm={confirmDeleteOption}
        onCancel={() => setDeleteOptionTarget(null)}
      />
    </div>
  );
}

function FormModal({
  title,
  children,
  onCancel,
  onSave,
}: {
  title: string;
  children: ReactNode;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
      <div className="relative w-full max-w-lg rounded-xl border border-border bg-card p-6">
        <button
          type="button"
          onClick={onCancel}
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-muted/90 text-muted-foreground transition hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
        <h3 className="mb-4">{title}</h3>
        <div className="space-y-3">{children}</div>
        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-lg bg-muted px-4 py-2 text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            className="flex-1 rounded-lg bg-primary px-4 py-2 text-primary-foreground"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function NameFields<T extends { nameEn: string; nameMy: string; nameTh: string }>({
  values,
  setValues,
}: {
  values: T;
  setValues: Dispatch<SetStateAction<T>>;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <div>
        <label className="text-sm">Name (English)</label>
        <input
          value={values.nameEn}
          onChange={(event) => setValues((prev) => ({ ...prev, nameEn: event.target.value }))}
          className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
        />
      </div>
      <div>
        <label className="text-sm">Name (Thai)</label>
        <input
          value={values.nameTh}
          onChange={(event) => setValues((prev) => ({ ...prev, nameTh: event.target.value }))}
          className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
        />
      </div>
      <div>
        <label className="text-sm">Name (Burmese)</label>
        <input
          value={values.nameMy}
          onChange={(event) => setValues((prev) => ({ ...prev, nameMy: event.target.value }))}
          className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
        />
      </div>
    </div>
  );
}
