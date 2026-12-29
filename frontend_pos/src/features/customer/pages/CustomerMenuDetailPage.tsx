import { BrandImage } from "../../../shared/BrandImage";
import { LEGACY_BOX_FEE } from "../../../shared/legacyBoxFee";
import { useOrderingShop } from "../usePublicShop";
import { useCustomerTableSelection } from "../useCustomerTableSelection";
import { getDeliverySession } from "../deliverySession";
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getMenuItemAddOns } from "../../../api/addonApi";
import { getMenuById } from "../../../api/menuApi";
import { getMenuItemModifiers } from "../../../api/modifierApi";
import type {
  AddOn,
  MenuItem,
  MenuItemAddOnAssignment,
  MenuItemModifierAssignment,
  ModifierOption,
} from "../../../types/domain";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { useLanguage } from "../../../contexts/LanguageContext";
import { useCustomerCart } from "../CustomerCartContext";
import {
  getMenuItemDescription,
  getMenuItemName,
  getLocalizedName,
  getCustomerLineUnitPrice,
  resolveCustomerImageUrl,
  toCartItem,
} from "../customerTypes";
import { CustomerEmptyState } from "../components/CustomerEmptyState";
import { CustomerHeader } from "../components/CustomerHeader";
import { CustomerShell } from "../components/CustomerShell";
import { QuantitySelector } from "../components/QuantitySelector";
import { StickyCheckoutFooter } from "../components/StickyCheckoutFooter";
import { getCustomerText } from "../customerI18n";
import { getCustomerMenuPath } from "../customerSessionOrders";
import {
  getActiveAddOnsFromMenuItem,
  getCustomerMenuItemFromCache,
  getCustomerMenuItemModifiersFromCache,
  loadCustomerMenu,
} from "../customerMenuStore";

export function CustomerMenuDetailPage() {
  const shop = useOrderingShop();
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { addToCart, cart } = useCustomerCart();
  const routeMode = searchParams.get("orderMode");
  const orderMode = routeMode === "DINE_IN" || routeMode === "DELIVERY" ? routeMode : "TAKEAWAY";
  const orderSource =
    orderMode === "DELIVERY" || location.pathname.startsWith("/delivery") ? "DELIVERY" : "TABLE";
  const deliverySessionId = useMemo(
    () => (orderMode === "DELIVERY" ? getDeliverySession().id : null),
    [orderMode],
  );
  const selection = useCustomerTableSelection({
    mode: orderMode,
    source: orderSource,
    tableId: orderSource === "TABLE" ? searchParams.get("tableId") : null,
    deliverySessionId,
  });
  const table = selection.table;
  const { language } = useLanguage();
  const effectiveTableId = searchParams.get("tableId");
  const menuPath = getCustomerMenuPath({
    mode: orderMode,
    source: orderSource,
    tableId: effectiveTableId,
  });
  const [item, setItem] = useState<MenuItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [availableAddOns, setAvailableAddOns] = useState<AddOn[]>([]);
  const [modifierAssignments, setModifierAssignments] = useState<MenuItemModifierAssignment[]>([]);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [selectedModifierOptionIds, setSelectedModifierOptionIds] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!id) return;
      setLoading(true);
      try {
        let menuItem = getCustomerMenuItemFromCache(id);
        if (!menuItem) {
          const menu = await loadCustomerMenu();
          menuItem = menu.items.find((item) => item.id === id) ?? null;
        }
        if (!menuItem) {
          menuItem = await getMenuById(id);
        }
        if (!active) return;
        setItem(menuItem);

        const cachedAddOns = getActiveAddOnsFromMenuItem(id);
        const cachedModifiers = getCustomerMenuItemModifiersFromCache(id);

        const [addOnAssignments, modifierAssignments] = await Promise.all([
          menuItem.hasActiveAddOns === true && cachedAddOns == null
            ? getMenuItemAddOns(id)
            : Promise.resolve([]),
          menuItem.hasActiveModifiers === true && cachedModifiers == null
            ? getMenuItemModifiers(id)
            : Promise.resolve([]),
        ]);

        if (!active) return;
        setAvailableAddOns(
          cachedAddOns ??
            (addOnAssignments as MenuItemAddOnAssignment[])
              .map((assignment) => assignment.addOn)
              .filter((addOn) => addOn.isActive !== false),
        );

        const assignments = (
          cachedModifiers ?? (modifierAssignments as MenuItemModifierAssignment[])
        )
          .filter((assignment) => assignment.modifierGroup?.isActive !== false)
          .map((assignment) => ({
            ...assignment,
            modifierGroup: {
              ...assignment.modifierGroup,
              options: (assignment.modifierGroup.options ?? []).filter(
                (option) => option.isActive !== false,
              ),
            },
          }));
        setModifierAssignments(assignments);
        setSelectedModifierOptionIds(
          assignments
            .map((assignment) => assignment.defaultModifierOptionId)
            .filter((id): id is string => Boolean(id)),
        );
      } catch (error) {
        if (!active) return;
        setItem(null);
        if (!active) return;
        setAvailableAddOns([]);
        setModifierAssignments([]);
        toast.error(getErrorMessage(error, "Unable to load menu item"));
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [id]);

  const handleAdd = () => {
    if (!item || !selection.editable) return;
    if (effectiveTableId && table && !table.isActive) {
      toast.error(`${table.name} is currently closed for ordering.`);
      return;
    }
    const stockLimit = item.hasStockTracking && item.stock != null ? Number(item.stock) : null;

    if (stockLimit != null && stockLimit < 1) {
      toast.error("This item is sold out");
      return;
    }

    if (stockLimit != null && quantity > stockLimit) {
      toast.error(`Only ${stockLimit} left in stock`);
      setQuantity(stockLimit);
      return;
    }

    if (stockLimit != null) {
      const currentCartQty = cart
        .filter((cartItem) => cartItem.menuItemId === item.id)
        .reduce((sum, cartItem) => sum + cartItem.quantity, 0);
      const remaining = stockLimit - currentCartQty;

      if (remaining < 1) {
        toast.error(`Only ${stockLimit} left in stock`);
        return;
      }

      if (quantity > remaining) {
        toast.error(`Only ${remaining} more can be added`);
        setQuantity(remaining);
        return;
      }
    }

    const missingRequired = modifierAssignments.find(
      (assignment) =>
        Number(assignment.minSelection ?? 0) > 0 &&
        (assignment.modifierGroup.options ?? []).filter((option) =>
          selectedModifierOptionIds.includes(option.id),
        ).length < Number(assignment.minSelection ?? 0),
    );

    if (missingRequired) {
      toast.error(`Please choose ${getLocalizedName(missingRequired.modifierGroup, language)}`);
      return;
    }

    const selectedAddOns = availableAddOns.filter((addOn) => selectedAddOnIds.includes(addOn.id));
    const selectedOptions = modifierAssignments
      .flatMap((assignment) => assignment.modifierGroup.options ?? [])
      .filter((option) => selectedModifierOptionIds.includes(option.id));

    addToCart(
      toCartItem(item, quantity, note, selectedAddOns, selectedOptions, language, orderMode),
    );
    toast.success(`${getMenuItemName(item, language)} added to cart`);
    navigate(menuPath);
  };

  const toggleAddOn = (addOnId: string) => {
    setSelectedAddOnIds((prev) =>
      prev.includes(addOnId) ? prev.filter((id) => id !== addOnId) : [...prev, addOnId],
    );
  };

  const selectModifierOption = (assignment: MenuItemModifierAssignment, option: ModifierOption) => {
    const optionIdsInGroup = (assignment.modifierGroup.options ?? []).map((item) => item.id);
    const minSelection = Number(assignment.minSelection ?? 0);
    const maxSelection = Number(assignment.maxSelection ?? 1);

    setSelectedModifierOptionIds((prev) => {
      const selectedInGroup = prev.filter((id) => optionIdsInGroup.includes(id));
      const isSelected = selectedInGroup.includes(option.id);

      if (maxSelection <= 1) {
        if (isSelected) {
          // Optional single-select group can be cleared.
          if (minSelection === 0) {
            return prev.filter((id) => id !== option.id);
          }
          return prev;
        }

        return [...prev.filter((id) => !optionIdsInGroup.includes(id)), option.id];
      }

      if (isSelected) {
        if (selectedInGroup.length <= minSelection) {
          return prev;
        }
        return prev.filter((id) => id !== option.id);
      }

      if (selectedInGroup.length >= maxSelection) {
        toast.error(`You can select up to ${maxSelection} options`);
        return prev;
      }

      return [...prev, option.id];
    });
  };

  const clearModifierSelection = (assignment: MenuItemModifierAssignment) => {
    const optionIdsInGroup = (assignment.modifierGroup.options ?? []).map((item) => item.id);
    setSelectedModifierOptionIds((prev) => prev.filter((id) => !optionIdsInGroup.includes(id)));
  };

  if (loading) {
    return (
      <CustomerShell bottomPadding={false}>
        <CustomerHeader title={getCustomerText(language, "loading")} backTo={menuPath} />
        <div className="p-4">
          <div className="h-72 animate-pulse rounded-xl bg-muted" />
          <div className="mt-5 h-6 w-2/3 animate-pulse rounded bg-muted" />
          <div className="mt-3 h-4 w-full animate-pulse rounded bg-muted" />
        </div>
      </CustomerShell>
    );
  }

  if (!item) {
    return (
      <CustomerShell>
        <CustomerHeader title={getCustomerText(language, "itemNotFound")} backTo={menuPath} />
        <CustomerEmptyState
          title={getCustomerText(language, "itemUnavailable")}
          description={getCustomerText(language, "itemRemovedOrPaused")}
        />
      </CustomerShell>
    );
  }

  const name = getMenuItemName(item, language);
  const description = getMenuItemDescription(item, language);
  const imageUrl = resolveCustomerImageUrl(item.imageUrl);
  const available = item.isAvailable !== false && item.isActive !== false;
  const stockLimit = item.hasStockTracking && item.stock != null ? Number(item.stock) : null;
  const inStock = stockLimit == null || stockLimit > 0;
  const selectedAddOns = availableAddOns.filter((addOn) => selectedAddOnIds.includes(addOn.id));
  const selectedOptions = modifierAssignments
    .flatMap((assignment) => assignment.modifierGroup.options ?? [])
    .filter((option) => selectedModifierOptionIds.includes(option.id));
  const missingRequiredGroups = modifierAssignments.filter(
    (assignment) =>
      Number(assignment.minSelection ?? 0) > 0 &&
      (assignment.modifierGroup.options ?? []).filter((option) =>
        selectedModifierOptionIds.includes(option.id),
      ).length < Number(assignment.minSelection ?? 0),
  );
  const unitPrice = getCustomerLineUnitPrice(item, selectedAddOns, selectedOptions, orderMode);

  return (
    <CustomerShell bottomPadding={false}>
      <CustomerHeader title={getCustomerText(language, "menuDetail")} backTo={menuPath} />
      <main className="pb-28">
        <div className="h-80 bg-muted">
          {imageUrl ? (
            <BrandImage
              src={imageUrl}
              alt={name}
              decoding="async"
              width={768}
              height={320}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              {shop.name}
            </div>
          )}
        </div>

        <div className="space-y-6 p-5">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold">{name}</h1>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {description || getCustomerText(language, "itemFreshlyPrepared")}
                </p>
              </div>
              <p className="whitespace-nowrap text-xl font-semibold text-primary">
                {formatCurrency(unitPrice)}
              </p>
            </div>
            {orderMode !== "DINE_IN" && item.boxFeeEnabled && (
              <p className="mt-2 text-xs text-muted-foreground">
                {getCustomerText(language, "includesBoxFee", {
                  amount: formatCurrency(Number(item.boxFee ?? LEGACY_BOX_FEE)),
                })}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold">
                  {getCustomerText(language, "quantityLabel")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {stockLimit != null
                    ? getCustomerText(language, "currentlyAvailableCount", { count: stockLimit })
                    : getCustomerText(language, "chooseHowManyToAdd")}
                </p>
              </div>
              <QuantitySelector
                value={quantity}
                onChange={setQuantity}
                max={stockLimit ?? undefined}
              />
            </div>
          </div>

          {modifierAssignments.length > 0 && (
            <div className="space-y-4">
              {modifierAssignments.map((assignment) => (
                <section
                  key={assignment.modifierGroupId}
                  className="rounded-xl border border-border bg-card p-4"
                >
                  {(() => {
                    const selectedCount = (assignment.modifierGroup.options ?? []).filter(
                      (option) => selectedModifierOptionIds.includes(option.id),
                    ).length;
                    const minSelection = Number(assignment.minSelection ?? 0);
                    const maxSelection = Number(assignment.maxSelection ?? 1);
                    const isSingleSelect = maxSelection === 1;
                    const canClearSelection = minSelection === 0;

                    return (
                      <>
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div>
                            <h2 className="text-base font-semibold">
                              {getLocalizedName(assignment.modifierGroup, language)}
                            </h2>
                            <p className="text-sm text-muted-foreground">
                              {isSingleSelect
                                ? minSelection > 0
                                  ? getCustomerText(language, "chooseOneOption")
                                  : getCustomerText(language, "chooseOneOptionOrEmpty")
                                : minSelection > 0
                                  ? getCustomerText(language, "chooseRangeOptions", {
                                      min: minSelection,
                                      max: maxSelection,
                                    })
                                  : getCustomerText(language, "chooseUpToOptions", {
                                      max: maxSelection,
                                    })}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {selectedCount > 0 && canClearSelection && (
                              <button
                                type="button"
                                onClick={() => clearModifierSelection(assignment)}
                                className="rounded-full border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
                              >
                                {getCustomerText(language, "unselect")}
                              </button>
                            )}
                            {minSelection > 0 && (
                              <span className="rounded-full bg-warning/20 px-2 py-1 text-xs text-warning">
                                {getCustomerText(language, "required")}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="space-y-2">
                          {(assignment.modifierGroup.options ?? []).map((option) => (
                            <label
                              key={option.id}
                              className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                            >
                              <span>
                                <span className="block text-sm font-medium">
                                  {getLocalizedName(option, language)}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  {option.extraPrice
                                    ? `+ ${formatCurrency(Number(option.extraPrice))}`
                                    : getCustomerText(language, "noExtraPrice")}
                                </span>
                              </span>
                              <input
                                type={isSingleSelect ? "radio" : "checkbox"}
                                name={assignment.modifierGroupId}
                                checked={selectedModifierOptionIds.includes(option.id)}
                                onChange={() => selectModifierOption(assignment, option)}
                              />
                            </label>
                          ))}
                        </div>
                      </>
                    );
                  })()}
                </section>
              ))}
              {missingRequiredGroups.length > 0 && (
                <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
                  <p className="font-semibold">
                    {getCustomerText(language, "requiredSelectionsMissing")}
                  </p>
                  <ul className="mt-2 space-y-1">
                    {missingRequiredGroups.map((assignment) => (
                      <li key={assignment.modifierGroupId}>
                        {getLocalizedName(assignment.modifierGroup, language)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {availableAddOns.length > 0 && (
            <section className="rounded-xl border border-border bg-card p-4">
              <h2 className="text-base font-semibold">{getCustomerText(language, "addOns")}</h2>
              <p className="text-sm text-muted-foreground">{getCustomerText(language, "extras")}</p>
              <div className="mt-3 space-y-2">
                {availableAddOns.map((addOn) => (
                  <label
                    key={addOn.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <span>
                      <span className="block text-sm font-medium">
                        {getLocalizedName(addOn, language)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        + {formatCurrency(Number(addOn.price))}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={selectedAddOnIds.includes(addOn.id)}
                      onChange={() => toggleAddOn(addOn.id)}
                    />
                  </label>
                ))}
              </div>
            </section>
          )}

          <div>
            <label className="text-base font-semibold">
              {getCustomerText(language, "specialRequest")}
            </label>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={getCustomerText(language, "specialRequestPlaceholder")}
              rows={4}
              className="mt-2 w-full resize-none rounded-xl border border-border bg-input-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          {(!available || !inStock) && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
              {inStock
                ? getCustomerText(language, "itemCurrentlyUnavailable")
                : getCustomerText(language, "itemSoldOut")}
            </div>
          )}
        </div>
      </main>

      <StickyCheckoutFooter
        total={unitPrice * quantity}
        buttonText={getCustomerText(language, "addToCartButton")}
        disabled={!selection.editable || !available || !inStock || missingRequiredGroups.length > 0}
        onClick={handleAdd}
      />
    </CustomerShell>
  );
}
