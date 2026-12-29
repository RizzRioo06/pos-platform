import { MAX_PRODUCT_UNITS } from "../catalog";
import { Check, Loader2, Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { getMenuItemAddOns } from "../../../api/addonApi";
import { getMenuItemModifiers } from "../../../api/modifierApi";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { Button } from "../../../shared/ui/Button";
import { useLanguage } from "../../../contexts/LanguageContext";
import type {
  AddOn,
  MenuItem,
  MenuItemAddOnAssignment,
  MenuItemModifierAssignment,
  ModifierOption,
} from "../../../types/domain";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import {
  getLocalizedName,
  getMenuItemName,
  toCartItem,
  type CustomerCartItem,
  type CustomerOrderType,
} from "../../customer/customerTypes";
import { needsItemOptions } from "../manualOrder";

const activeOptions = (assignment: MenuItemModifierAssignment) =>
  (assignment.modifierGroup.options ?? []).filter((option) => option.isActive !== false);

interface Props {
  item: MenuItem;
  busy?: boolean;
  line?: CustomerCartItem;
  orderType: CustomerOrderType;
  maxQuantity: number | null;
  onSave: (line: CustomerCartItem) => void;
  onClose: () => void;
}

export function ManualItemDialog({
  item: selectedItem,
  busy = false,
  line,
  orderType,
  maxQuantity,
  onSave,
  onClose,
}: Props) {
  const { language } = useLanguage();
  const [availableAddOns, setAvailableAddOns] = useState<AddOn[]>([]);
  const [modifierAssignments, setModifierAssignments] = useState<MenuItemModifierAssignment[]>([]);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState(line?.addOnIds ?? []);
  const [selectedModifierOptionIds, setSelectedModifierOptionIds] = useState(
    line?.modifierOptionIds ?? [],
  );
  const [quantity, setQuantity] = useState(String(line?.quantity ?? 1));
  const [itemNote, setItemNote] = useState(line?.note ?? "");
  const [loading, setLoading] = useState(needsItemOptions(selectedItem));
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const itemQuantity = Number(quantity);
  const limit = Math.min(maxQuantity ?? MAX_PRODUCT_UNITS, MAX_PRODUCT_UNITS);
  const validQuantity =
    /^\d+$/.test(quantity) &&
    Number.isSafeInteger(itemQuantity) &&
    itemQuantity > 0 &&
    itemQuantity <= limit;

  useEffect(() => {
    if (!needsItemOptions(selectedItem)) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const [addOnAssignments, assignments] = await Promise.all([
          getMenuItemAddOns(selectedItem.id),
          getMenuItemModifiers(selectedItem.id),
        ]);
        const addOns = (addOnAssignments as MenuItemAddOnAssignment[])
          .map((assignment) => assignment.addOn)
          .filter((addOn) => addOn.isActive !== false);
        const modifiers = (assignments ?? [])
          .filter((assignment) => assignment.modifierGroup?.isActive !== false)
          .map((assignment) => ({
            ...assignment,
            modifierGroup: {
              ...assignment.modifierGroup,
              options: activeOptions(assignment),
            },
          }));
        if (!active) return;
        setAvailableAddOns(addOns);
        setModifierAssignments(modifiers);
        if (!line) {
          setSelectedModifierOptionIds(
            modifiers.flatMap((assignment) =>
              activeOptions(assignment)
                .filter((option) => option.id === assignment.defaultModifierOptionId)
                .map((option) => option.id),
            ),
          );
        }
      } catch (cause) {
        if (active) setError(getErrorMessage(cause, "Unable to load item options"));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [selectedItem, line, attempt]);

  const selectModifierOption = (assignment: MenuItemModifierAssignment, option: ModifierOption) => {
    const groupOptionIds = activeOptions(assignment).map((item) => item.id);
    const min = Number(assignment.minSelection ?? 0);
    const max = Number(assignment.maxSelection ?? 1);
    const selectedInGroup = selectedModifierOptionIds.filter((id) => groupOptionIds.includes(id));
    if (selectedInGroup.includes(option.id)) {
      if (selectedInGroup.length > min)
        setSelectedModifierOptionIds(selectedModifierOptionIds.filter((id) => id !== option.id));
    } else if (max === 1) {
      setSelectedModifierOptionIds([
        ...selectedModifierOptionIds.filter((id) => !groupOptionIds.includes(id)),
        option.id,
      ]);
    } else if (selectedInGroup.length >= max) {
      toast.error("Choose up to " + max + " options");
    } else {
      setSelectedModifierOptionIds([...selectedModifierOptionIds, option.id]);
    }
  };

  const addOns = availableAddOns.filter((entry) => selectedAddOnIds.includes(entry.id));
  const options = modifierAssignments
    .flatMap(activeOptions)
    .filter((option) => selectedModifierOptionIds.includes(option.id));
  const missingChoices =
    addOns.length !== selectedAddOnIds.length ||
    options.length !== selectedModifierOptionIds.length;

  const save = () => {
    if (busy || !validQuantity || loading || error) return;
    for (const assignment of modifierAssignments) {
      const count = activeOptions(assignment).filter((option) =>
        selectedModifierOptionIds.includes(option.id),
      ).length;
      if (count < (assignment.minSelection ?? 0) || count > (assignment.maxSelection ?? 1)) {
        toast.error("Review " + getLocalizedName(assignment.modifierGroup, language));
        return;
      }
    }
    const next = toCartItem(
      selectedItem,
      itemQuantity,
      itemNote,
      addOns,
      options,
      language,
      orderType,
    );
    onSave(line ? { ...next, cartId: line.cartId } : next);
  };

  return (
    <DialogFrame
      open
      title={getMenuItemName(selectedItem, language)}
      description={
        formatCurrency(Number(selectedItem.price)) +
        (maxQuantity === null ? "" : " · Up to " + maxQuantity + " available for this line")
      }
      busy={busy}
      onClose={onClose}
      closeLabel="Close item options"
      footer={
        !loading &&
        !error && (
          <div className="flex w-full flex-wrap items-center gap-3">
            <div className="flex items-center rounded-lg border border-border">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Decrease item quantity"
                disabled={!validQuantity || itemQuantity <= 1}
                onClick={() => setQuantity(String(itemQuantity - 1))}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <input
                value={quantity}
                inputMode="numeric"
                aria-label="Item quantity"
                aria-invalid={!validQuantity}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setQuantity(event.target.value)}
                className="h-11 w-16 bg-transparent text-center tabular-nums"
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Increase item quantity"
                disabled={!validQuantity || itemQuantity >= limit}
                onClick={() => setQuantity(String(itemQuantity + 1))}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            <Button className="min-w-28 flex-1" disabled={busy || !validQuantity} onClick={save}>
              {busy ? "Adding…" : line ? "Save changes" : "Add to order"}
            </Button>
            {!validQuantity && (
              <p role="alert" className="w-full text-sm text-destructive">
                Enter a whole quantity from 1 to {limit}.
              </p>
            )}
          </div>
        )
      }
    >
      {loading ? (
        <p role="status" className="flex gap-2">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading options…
        </p>
      ) : error ? (
        <div role="alert" className="space-y-2">
          <p>{error}</p>
          <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {missingChoices && (
            <p role="alert" className="text-sm text-destructive">
              Some previous choices are unavailable. Review the remaining options before saving.
            </p>
          )}
          {availableAddOns.length > 0 && (
            <fieldset>
              <legend className="font-semibold">Add-ons</legend>
              <div className="mt-2 space-y-2">
                {availableAddOns.map((addOn) => {
                  const checked = selectedAddOnIds.includes(addOn.id);
                  return (
                    <button
                      type="button"
                      key={addOn.id}
                      aria-pressed={checked}
                      onClick={() =>
                        setSelectedAddOnIds((current) =>
                          checked
                            ? current.filter((id) => id !== addOn.id)
                            : [...current, addOn.id],
                        )
                      }
                      className={`flex w-full items-center justify-between rounded-lg border p-3 ${checked ? "border-primary bg-primary/10" : "border-border"}`}
                    >
                      <span>{getLocalizedName(addOn, language)}</span>
                      <span className="flex items-center gap-2 text-sm">
                        +{formatCurrency(Number(addOn.price))}
                        {checked && <Check className="h-4 w-4 text-primary" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          {modifierAssignments.map((assignment) => (
            <fieldset key={assignment.modifierGroupId}>
              <legend className="font-semibold">
                {getLocalizedName(assignment.modifierGroup, language)}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  Choose {assignment.minSelection ?? 0}–{assignment.maxSelection ?? 1}
                </span>
              </legend>
              <div className="mt-2 space-y-2">
                {activeOptions(assignment).map((option) => {
                  const checked = selectedModifierOptionIds.includes(option.id);
                  return (
                    <button
                      type="button"
                      key={option.id}
                      aria-pressed={checked}
                      onClick={() => selectModifierOption(assignment, option)}
                      className={`flex w-full items-center justify-between rounded-lg border p-3 ${checked ? "border-primary bg-primary/10" : "border-border"}`}
                    >
                      <span>{getLocalizedName(option, language)}</span>
                      <span className="flex items-center gap-2 text-sm">
                        {Number(option.extraPrice) > 0
                          ? `+${formatCurrency(Number(option.extraPrice))}`
                          : "Included"}
                        {checked && <Check className="h-4 w-4 text-primary" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}

          <label className="block text-sm font-medium">
            Item note (optional)
            <textarea
              value={itemNote}
              onChange={(event) => setItemNote(event.target.value)}
              maxLength={500}
              rows={2}
              className="mt-1 w-full rounded-lg border border-border bg-background p-3 font-normal"
            />
          </label>
        </div>
      )}
    </DialogFrame>
  );
}
