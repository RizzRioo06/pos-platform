import { Check, Loader2, Minus, Plus, Search, ShoppingCart, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { getMenuItemAddOns } from "../../../api/addonApi";
import { getCustomerMenu } from "../../../api/customerMenuApi";
import { getMenuItemModifiers } from "../../../api/modifierApi";
import { createManualOrder, type CreateOrderPayload } from "../../../api/orderApi";
import { listTables } from "../../../api/tableApi";
import { useLanguage } from "../../../contexts/LanguageContext";
import type {
  AddOn,
  Category,
  MenuItem,
  MenuItemAddOnAssignment,
  MenuItemModifierAssignment,
  ModifierOption,
  RestaurantTable,
} from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";
import { formatCurrency } from "../../../utils/format";
import { getCustomerText } from "../../customer/customerI18n";
import {
  getLocalizedName,
  getMenuItemName,
  resolveCustomerImageUrl,
  toCartItem,
  type CustomerCartItem,
  type CustomerOrderType,
} from "../../customer/customerTypes";
import {
  buildManualOrderPayload,
  createManualDeliverySession,
  createManualOrderKey,
  getManualLineUnitPrice,
} from "../manualOrder";

interface PendingManualOrder {
  fingerprint: string;
  key: string;
  payload: CreateOrderPayload;
}

const orderTypes: Array<{ value: CustomerOrderType; label: string; description: string }> = [
  { value: "DINE_IN", label: "Dine in", description: "Choose an active table" },
  { value: "TAKEAWAY", label: "Takeaway", description: "Order for collection" },
  { value: "DELIVERY", label: "Delivery", description: "Creates a fresh delivery" },
];

const activeOptions = (assignment: MenuItemModifierAssignment) =>
  (assignment.modifierGroup.options ?? []).filter((option) => option.isActive !== false);

const TODAY_SPECIALS_CATEGORY_ID = "__today_specials__";

export function ManualOrderPage() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const submitGuard = useRef(false);
  const [loading, setLoading] = useState(true);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [dailySpecialIds, setDailySpecialIds] = useState<Set<string>>(() => new Set());
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [orderType, setOrderType] = useState<CustomerOrderType>("DINE_IN");
  const [tableId, setTableId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("10");
  const [orderNote, setOrderNote] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [cart, setCart] = useState<CustomerCartItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [configurationLoading, setConfigurationLoading] = useState(false);
  const [availableAddOns, setAvailableAddOns] = useState<AddOn[]>([]);
  const [modifierAssignments, setModifierAssignments] = useState<MenuItemModifierAssignment[]>([]);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [selectedModifierOptionIds, setSelectedModifierOptionIds] = useState<string[]>([]);
  const [itemQuantity, setItemQuantity] = useState(1);
  const [itemNote, setItemNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pendingRequest, setPendingRequest] = useState<PendingManualOrder | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const [menu, tableData] = await Promise.all([getCustomerMenu(), listTables()]);
        if (!active) return;
        setMenuItems(
          menu.items.filter(
            (item) =>
              item.isActive !== false &&
              item.isAvailable !== false &&
              (!item.hasStockTracking || Number(item.stock ?? 0) > 0),
          ),
        );
        setCategories(menu.categories.filter((category) => category.isActive !== false));
        setDailySpecialIds(new Set(menu.dailySpecialIds));
        const activeTables = (tableData ?? []).filter(
          (table) => table.isActive && table.name.trim().toLowerCase() !== "delivery",
        );
        setTables(activeTables);
        setTableId((current) => current || activeTables[0]?.id || "");
      } catch (error) {
        if (!active) return;
        toast.error(getErrorMessage(error, "Unable to load manual ordering"));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedItem) return undefined;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [selectedItem]);

  const selectedTable = tables.find((table) => table.id === tableId) ?? null;
  const fingerprint = JSON.stringify({
    orderType,
    tableId,
    customerName,
    customerPhone,
    deliveryAddress,
    deliveryLocation,
    deliveryFee,
    orderNote,
    cart: cart.map((item) => ({
      cartId: item.cartId,
      quantity: item.quantity,
      note: item.note,
      addOnIds: item.addOnIds,
      modifierOptionIds: item.modifierOptionIds,
    })),
  });

  const filteredMenu = useMemo(() => {
    const query = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      const isTodaySpecial = dailySpecialIds.has(item.id);
      const matchesCategory =
        categoryId === "all" ||
        (categoryId === TODAY_SPECIALS_CATEGORY_ID
          ? isTodaySpecial
          : !isTodaySpecial && item.categoryId === categoryId);
      const matchesSearch =
        !query ||
        [item.nameEn, item.nameMy, item.nameTh].some((name) => name?.toLowerCase().includes(query));
      return matchesCategory && matchesSearch;
    });
  }, [categoryId, dailySpecialIds, menuItems, search]);

  const todaysSpecialsLabel = getCustomerText(language, "todaysSpecials");
  const hasTodaysSpecials = menuItems.some((item) => dailySpecialIds.has(item.id));
  const menuSections = [
    {
      key: "specials",
      title: todaysSpecialsLabel,
      items: filteredMenu.filter((item) => dailySpecialIds.has(item.id)),
    },
    {
      key: "menu",
      title: null,
      items: filteredMenu.filter((item) => !dailySpecialIds.has(item.id)),
    },
  ].filter(({ items }) => items.length > 0);

  const subtotal = cart.reduce(
    (sum, item) => sum + getManualLineUnitPrice(item, orderType) * item.quantity,
    0,
  );
  const numericDeliveryFee = Number(deliveryFee) || 0;
  const total = subtotal + (orderType === "DELIVERY" ? Math.max(0, numericDeliveryFee) : 0);

  const closeConfiguration = () => {
    setSelectedItem(null);
    setAvailableAddOns([]);
    setModifierAssignments([]);
    setSelectedAddOnIds([]);
    setSelectedModifierOptionIds([]);
    setItemQuantity(1);
    setItemNote("");
  };

  const openConfiguration = async (item: MenuItem) => {
    setSelectedItem(item);
    setConfigurationLoading(true);
    setAvailableAddOns([]);
    setModifierAssignments([]);
    setSelectedAddOnIds([]);
    setSelectedModifierOptionIds([]);
    setItemQuantity(1);
    setItemNote("");
    try {
      const [addOnAssignments, assignments] = await Promise.all([
        getMenuItemAddOns(item.id),
        getMenuItemModifiers(item.id),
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
      setAvailableAddOns(addOns);
      setModifierAssignments(modifiers);
      setSelectedModifierOptionIds(
        modifiers
          .map((assignment) => assignment.defaultModifierOptionId)
          .filter((id): id is string => Boolean(id)),
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to load item options"));
      closeConfiguration();
    } finally {
      setConfigurationLoading(false);
    }
  };

  const selectModifierOption = (assignment: MenuItemModifierAssignment, option: ModifierOption) => {
    const groupOptionIds = activeOptions(assignment).map((item) => item.id);
    const min = Number(assignment.minSelection ?? 0);
    const max = Number(assignment.maxSelection ?? 1);
    setSelectedModifierOptionIds((current) => {
      const selectedInGroup = current.filter((id) => groupOptionIds.includes(id));
      const selected = selectedInGroup.includes(option.id);
      if (max <= 1) {
        if (selected) {
          return min === 0 ? current.filter((id) => id !== option.id) : current;
        }
        return [...current.filter((id) => !groupOptionIds.includes(id)), option.id];
      }
      if (selected) {
        return selectedInGroup.length > min ? current.filter((id) => id !== option.id) : current;
      }
      if (selectedInGroup.length >= max) {
        toast.error(`Choose up to ${max} options`);
        return current;
      }
      return [...current, option.id];
    });
  };

  const addConfiguredItem = () => {
    if (!selectedItem) return;
    const missing = modifierAssignments.find(
      (assignment) =>
        activeOptions(assignment).filter((option) => selectedModifierOptionIds.includes(option.id))
          .length < Number(assignment.minSelection ?? 0),
    );
    if (missing) {
      toast.error(`Please choose ${getLocalizedName(missing.modifierGroup, language)}`);
      return;
    }
    const currentQuantity = cart
      .filter((item) => item.menuItemId === selectedItem.id)
      .reduce((sum, item) => sum + item.quantity, 0);
    const stock = selectedItem.hasStockTracking ? Number(selectedItem.stock ?? 0) : null;
    if (stock != null && currentQuantity + itemQuantity > stock) {
      toast.error(`Only ${Math.max(0, stock - currentQuantity)} more available`);
      return;
    }
    const addOns = availableAddOns.filter((addOn) => selectedAddOnIds.includes(addOn.id));
    const options = modifierAssignments
      .flatMap(activeOptions)
      .filter((option) => selectedModifierOptionIds.includes(option.id));
    setCart((current) => [
      ...current,
      toCartItem(selectedItem, itemQuantity, itemNote, addOns, options, language, orderType),
    ]);
    closeConfiguration();
  };

  const updateQuantity = (cartId: string, delta: number) => {
    setCart((current) =>
      current
        .map((item) => {
          if (item.cartId !== cartId) return item;
          const next = item.quantity + delta;
          const totalOtherQuantity = current
            .filter((other) => other.cartId !== cartId && other.menuItemId === item.menuItemId)
            .reduce((sum, other) => sum + other.quantity, 0);
          const stock = item.hasStockTracking ? Number(item.stock ?? 0) : null;
          if (stock != null && next + totalOtherQuantity > stock) {
            toast.error(`Only ${stock} available`);
            return item;
          }
          return { ...item, quantity: next };
        })
        .filter((item) => item.quantity > 0),
    );
  };

  const validateOrder = () => {
    if (cart.length === 0) return "Add at least one item";
    if (orderType === "DINE_IN" && !selectedTable) return "Choose an active table";
    if (orderType !== "DINE_IN" && !customerName.trim()) return "Customer name is required";
    if (orderType === "DELIVERY" && !deliveryAddress.trim()) {
      return "Delivery address is required";
    }
    if (orderType === "DELIVERY" && numericDeliveryFee < 0) {
      return "Delivery fee cannot be negative";
    }
    return null;
  };

  const submitOrder = async () => {
    if (submitGuard.current) return;
    const validationError = validateOrder();
    if (validationError) {
      toast.error(validationError);
      return;
    }
    submitGuard.current = true;
    setSubmitting(true);
    let request = pendingRequest?.fingerprint === fingerprint ? pendingRequest : null;
    try {
      if (!request) {
        request = {
          fingerprint,
          key: createManualOrderKey(),
          payload: buildManualOrderPayload({
            orderType,
            tableId: selectedTable?.id,
            tableNumber: selectedTable?.name,
            customerName,
            customerPhone,
            orderNote,
            deliveryAddress,
            deliveryLocation,
            deliveryFee: numericDeliveryFee,
            deliverySession: orderType === "DELIVERY" ? createManualDeliverySession() : null,
            items: cart,
          }),
        };
        setPendingRequest(request);
      }
      const order = await createManualOrder(request.payload, request.key);
      setPendingRequest(null);
      setCart([]);
      toast.success("Order created and sent to the kitchen");
      navigate(`/admin/order-detail?orderId=${order.id}`);
    } catch (error) {
      toast.error(
        `${getErrorMessage(error, "Unable to create order")}. You can safely retry this order.`,
      );
    } finally {
      submitGuard.current = false;
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading manual ordering...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">New order</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter an order for a customer. It uses the same stock checks and kitchen printing as QR
          orders.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {orderTypes.map((type) => (
          <button
            key={type.value}
            type="button"
            onClick={() => setOrderType(type.value)}
            className={`rounded-xl border p-4 text-left transition-colors ${
              orderType === type.value
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card hover:bg-muted"
            }`}
          >
            <span className="font-semibold">{type.label}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{type.description}</span>
          </button>
        ))}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
        <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <label className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search menu"
                className="h-11 w-full rounded-lg border border-border bg-background pl-10 pr-3 outline-none focus:border-primary"
              />
            </label>
            <select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="h-11 rounded-lg border border-border bg-background px-3 outline-none focus:border-primary"
            >
              <option value="all">All categories</option>
              {hasTodaysSpecials && (
                <option value={TODAY_SPECIALS_CATEGORY_ID}>{todaysSpecialsLabel}</option>
              )}
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {getLocalizedName(category, language)}
                </option>
              ))}
            </select>
          </div>

          {filteredMenu.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
              No available menu items match this search.
            </div>
          ) : (
            menuSections.map(({ key, title, items }) => (
              <div key={key} className="space-y-3">
                {title && <h3 className="font-semibold">{title}</h3>}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => {
                    const imageUrl = resolveCustomerImageUrl(item.imageUrl);
                    return (
                      <button
                        type="button"
                        key={item.id}
                        onClick={() => void openConfiguration(item)}
                        className="overflow-hidden rounded-xl border border-border bg-background text-left transition hover:border-primary hover:shadow-sm"
                      >
                        <div className="h-28 bg-muted">
                          {imageUrl ? (
                            <img src={imageUrl} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                              No image
                            </div>
                          )}
                        </div>
                        <div className="p-3">
                          <p className="line-clamp-2 min-h-10 font-medium">
                            {getMenuItemName(item, language)}
                          </p>
                          <div className="mt-2 flex items-center justify-between text-sm">
                            <span className="font-semibold text-primary">
                              {formatCurrency(Number(item.price))}
                            </span>
                            {item.hasStockTracking && (
                              <span className="text-xs text-muted-foreground">{item.stock} left</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </section>

        <aside className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5 xl:sticky xl:top-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <ShoppingCart className="h-5 w-5" /> Current order
            </h2>
            <span className="text-sm text-muted-foreground">
              {cart.reduce((sum, item) => sum + item.quantity, 0)} items
            </span>
          </div>

          {cart.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
              Select menu items to begin.
            </div>
          ) : (
            <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {cart.map((item) => (
                <div key={item.cartId} className="rounded-lg border border-border p-3">
                  <div className="flex justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.name}</p>
                      {[...item.addOns, ...item.modifierOptions].length > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {[...item.addOns, ...item.modifierOptions]
                            .map((option) => getLocalizedName(option, language))
                            .join(", ")}
                        </p>
                      )}
                      {item.note && <p className="mt-1 text-xs">Note: {item.note}</p>}
                    </div>
                    <button
                      type="button"
                      aria-label="Remove item"
                      onClick={() =>
                        setCart((current) => current.filter((line) => line.cartId !== item.cartId))
                      }
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex items-center rounded-lg border border-border">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => updateQuantity(item.cartId, -1)}
                        className="p-2 hover:bg-muted"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-8 text-center text-sm">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => updateQuantity(item.cartId, 1)}
                        className="p-2 hover:bg-muted"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="font-medium">
                      {formatCurrency(getManualLineUnitPrice(item, orderType) * item.quantity)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-3 border-t border-border pt-4">
            {orderType === "DINE_IN" ? (
              <label className="block text-sm font-medium">
                Table
                <select
                  value={tableId}
                  onChange={(event) => setTableId(event.target.value)}
                  className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 font-normal"
                >
                  <option value="">Choose a table</option>
                  {tables.map((table) => (
                    <option key={table.id} value={table.id}>
                      {table.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block text-sm font-medium">
                Customer name
                <input
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  maxLength={120}
                  className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 font-normal"
                />
              </label>
            )}
            {orderType === "DELIVERY" && (
              <>
                <label className="block text-sm font-medium">
                  Phone
                  <input
                    value={customerPhone}
                    onChange={(event) => setCustomerPhone(event.target.value)}
                    maxLength={40}
                    className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 font-normal"
                  />
                </label>
                <label className="block text-sm font-medium">
                  Delivery address
                  <textarea
                    value={deliveryAddress}
                    onChange={(event) => setDeliveryAddress(event.target.value)}
                    rows={2}
                    className="mt-1 w-full rounded-lg border border-border bg-background p-3 font-normal"
                  />
                </label>
                <label className="block text-sm font-medium">
                  Map link or location note (optional)
                  <input
                    value={deliveryLocation}
                    onChange={(event) => setDeliveryLocation(event.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 font-normal"
                  />
                </label>
                <label className="block text-sm font-medium">
                  Delivery fee
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={deliveryFee}
                    onChange={(event) => setDeliveryFee(event.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 font-normal"
                  />
                </label>
              </>
            )}
            <label className="block text-sm font-medium">
              Order note (optional)
              <textarea
                value={orderNote}
                onChange={(event) => setOrderNote(event.target.value)}
                maxLength={500}
                rows={2}
                className="mt-1 w-full rounded-lg border border-border bg-background p-3 font-normal"
              />
            </label>
          </div>

          <div className="space-y-2 border-t border-border pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>
            {orderType === "DELIVERY" && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Delivery fee</span>
                <span>{formatCurrency(Math.max(0, numericDeliveryFee))}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-semibold">
              <span>Total</span>
              <span>{formatCurrency(total)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting || cart.length === 0}
            onClick={() => void submitOrder()}
            className="flex h-12 w-full items-center justify-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Creating order...
              </>
            ) : (
              "Create order"
            )}
          </button>
        </aside>
      </div>

      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-card p-5 shadow-xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold">{getMenuItemName(selectedItem, language)}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {formatCurrency(Number(selectedItem.price))}
                </p>
              </div>
              <button
                type="button"
                onClick={closeConfiguration}
                className="rounded-lg p-2 hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {configurationLoading ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : (
              <div className="mt-5 space-y-5">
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

                <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
                  <div className="flex items-center rounded-lg border border-border">
                    <button
                      type="button"
                      onClick={() => setItemQuantity((quantity) => Math.max(1, quantity - 1))}
                      className="p-3 hover:bg-muted"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-10 text-center">{itemQuantity}</span>
                    <button
                      type="button"
                      onClick={() => setItemQuantity((quantity) => quantity + 1)}
                      className="p-3 hover:bg-muted"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={addConfiguredItem}
                    className="h-11 flex-1 rounded-lg bg-primary px-4 font-semibold text-primary-foreground"
                  >
                    Add to order
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
