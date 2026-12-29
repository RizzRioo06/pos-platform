import { CustomerPicker } from "../components/CustomerDirectory";
import { customerRef, type CustomerProfile } from "../../../api/customerProfileApi";
import { validAmount } from "../../../shared/amounts";
import { ManualItemDialog } from "../components/ManualItemDialog";
import { MAX_PRODUCT_UNITS } from "../catalog";
import { BrandImage } from "../../../shared/BrandImage";
import { useCatalogTerms } from "../layout/shopBrand";
import { registerTerms } from "../layout/staffWorkflow";
import { getOrderingSettings } from "../../../api/settingsApi";
import { isDeliveryTable } from "../deliveryTable";
import { Loader2, Minus, Plus, Search, ShoppingCart, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { getCustomerMenu } from "../../../api/customerMenuApi";
import { useAuthStore } from "../../../stores/authStore";
import { useDemoRuntime } from "../../../demo/context";
import { deployment } from "../../../config/runtime";
import { ManualOrderSession, type ManualOrderEditorProps } from "../components/ManualOrderSession";
import { recoverySlot } from "../manualOrderRecovery";
import { listTables } from "../../../api/tableApi";
import { useLanguage } from "../../../contexts/LanguageContext";
import type { Category, MenuItem, RestaurantTable } from "../../../types/domain";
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
  addPlainUnit,
  cartUnits,
  remainingUnits,
  needsItemOptions,
  buildManualOrderPayload,
  findScannedItem,
  createManualDeliverySession,
  createManualOrderKey,
  getManualLineUnitPrice,
} from "../manualOrder";

const orderTypes = (terms: ReturnType<typeof registerTerms>): Array<{ value: CustomerOrderType; label: string; description: string }> => [
  { value: "DINE_IN", label: "Dine in", description: "Choose an active table" },
  { value: "TAKEAWAY", label: terms.counter, description: terms.description },
  { value: "DELIVERY", label: "Delivery", description: "Creates a fresh delivery" },
];

const TODAY_SPECIALS_CATEGORY_ID = "__today_specials__";

export function ManualOrderPage() {
  const userId = useAuthStore((state) => state.user?.id);
  const token = useAuthStore((state) => state.token);
  const runtime = useDemoRuntime();
  if (!userId || !token) return <p role="status">Sign in to enter orders.</p>;
  const slot = recoverySlot(deployment.id, deployment.apiUrl, runtime.generation ?? "", userId);
  return <ManualOrderSession key={slot} slot={slot} token={token} editor={OrderForm} />;
}

function OrderForm({ submitting, online, onSubmit }: ManualOrderEditorProps) {
  const { catalog, item: itemLabel } = useCatalogTerms();
  const { language } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [dailySpecialIds, setDailySpecialIds] = useState<Set<string>>(() => new Set());
  const [tableOrdering, setTableOrdering] = useState(false);
  const [terms, setTerms] = useState(registerTerms());
  const [tableError, setTableError] = useState(false);
  const [tableAttempt, setTableAttempt] = useState(0);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [orderType, setOrderType] = useState<CustomerOrderType>("DINE_IN");
  const [tableId, setTableId] = useState("");
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [orderNote, setOrderNote] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [cart, setCart] = useState<CustomerCartItem[]>([]);
  const [selection, setSelection] = useState<{ item: MenuItem; line?: CustomerCartItem } | null>(
    null,
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const orderRef = useRef<HTMLElement>(null);
  const [feedback, setFeedback] = useState("");
  const units = useMemo(() => cartUnits(cart), [cart]);
  const itemIndex = useMemo(() => new Map(menuItems.map((item) => [item.id, item])), [menuItems]);
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        setLoadFailed(false);
        const [menu, { settings }] = await Promise.all([
          getCustomerMenu(),
          getOrderingSettings(),
        ]);
        if (!active) return;
        setTableOrdering(settings.tableOrdering !== false);
        setTerms(registerTerms(settings));
        setOrderType(settings.defaultOrderType);
        setDeliveryFee(String(settings.defaultDeliveryFee));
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
      } catch (error) {
        if (!active) return;
        setLoadFailed(true);
        toast.error(getErrorMessage(error, "Unable to load manual ordering"));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!tableOrdering || orderType !== "DINE_IN") return;
    let current = true;
    setTableError(false);
    setTables([]);
    listTables().then(rows => {
      if (!current) return;
      const available = rows.filter(table => table.isActive && !isDeliveryTable(table));
      setTables(available);
      setTableId(previous => available.some(table => table.id === previous) ? previous : available[0]?.id ?? "");
    }).catch(() => {
      if (current) setTableError(true);
    });
    return () => { current = false; };
  }, [orderType, tableOrdering, tableAttempt]);

  const selectedTable = orderType === "DINE_IN" ? tables.find((table) => table.id === tableId) ?? null : null;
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
        [item.nameEn, item.nameMy, item.nameTh, item.sku, item.barcode, item.productCode].some(
          (name) => name?.toLowerCase().includes(query),
        );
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

  const selectItem = (item: MenuItem, scanned = false) => {
    if (submitting || selection) return;
    if (remainingUnits(item, units) === 0) {
      toast.error("All available units are in the cart");
      return;
    }
    if (scanned) setSearch("");
    if (needsItemOptions(item) || (!scanned && item.sendToKitchen !== false)) {
      setSelection({ item });
      return;
    }
    const next = toCartItem(item, 1, "", [], [], language, orderType);
    setCart((current) => addPlainUnit(current, next));
    setFeedback(next.name + " · " + ((units.get(item.id) ?? 0) + 1) + " in order");
  };

  const scanItem = () => {
    const item = findScannedItem(menuItems, search);
    if (!item) {
      toast.error("No available item matches that SKU or barcode");
      searchRef.current?.select();
      return;
    }
    if (remainingUnits(item, units) === 0) searchRef.current?.select();
    selectItem(item, true);
  };

  const updateQuantity = (line: CustomerCartItem, delta: number) => {
    const item = itemIndex.get(line.menuItemId);
    if (!item) return;
    const next = line.quantity + delta;
    if (next > (remainingUnits(item, units, line) ?? MAX_PRODUCT_UNITS)) {
      toast.error("No more units available");
      return;
    }
    setFeedback("");
    setCart((current) =>
      current
        .map((entry) => (entry.cartId === line.cartId ? { ...entry, quantity: next } : entry))
        .filter((entry) => entry.quantity > 0),
    );
  };

  const validateOrder = () => {
    if (cart.length === 0) return "Add at least one item";
    if (orderType === "DINE_IN" && !selectedTable) return "Choose an active table";
    if (orderType !== "DINE_IN" && !customerName.trim()) return "Customer name is required";
    if (orderType === "DELIVERY" && !deliveryAddress.trim()) {
      return "Delivery address is required";
    }
    if (orderType === "DELIVERY" && !validAmount(deliveryFee)) {
      return "Enter a non-negative delivery fee with up to two decimal places.";
    }
    return null;
  };

  const submitOrder = async () => {
    const validationError = validateOrder();
    if (validationError) {
      toast.error(validationError);
      return;
    }
    await onSubmit({
      startedAt: Date.now(),
      total,
      lines: cart.map((item) => item.quantity + " × " + item.name),
      key: createManualOrderKey(),
      payload: {
        ...(profile && isAdmin ? { customerProfile: customerRef(profile) } : {}),
        ...buildManualOrderPayload({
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
      },
    });
  };

  if (loadFailed)
    return (
      <div role="alert" className="p-6">
        Couldn’t load manual ordering.{" "}
        <button className="underline" onClick={() => setAttempt((value) => value + 1)}>
          Try again
        </button>
      </div>
    );
  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading manual ordering...
      </div>
    );
  }

  return (
    <fieldset
      disabled={submitting}
      aria-busy={submitting}
      className="@container mx-auto min-w-0 max-w-7xl space-y-4"
    >
      <div>
        <h1 className="text-2xl font-semibold">{terms.create}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Scan a SKU or barcode and press Enter. Select an item to add it, then edit it in the
          order.
        </p>
      </div>

      <div className={`grid gap-2 sm:gap-3 ${tableOrdering ? "grid-cols-3" : "grid-cols-2"}`}>
        {orderTypes(terms).filter(type => tableOrdering || type.value !== "DINE_IN").map((type) => (
          <button
            key={type.value}
            type="button"
            aria-pressed={orderType === type.value}
            onClick={() => setOrderType(type.value)}
            className={`rounded-xl border p-2 text-left transition-colors sm:p-4 ${
              orderType === type.value
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card hover:bg-muted"
            }`}
          >
            <span className="font-semibold">{type.label}</span>
            <span className="mt-1 hidden text-xs text-muted-foreground sm:block">
              {type.description}
            </span>
          </button>
        ))}
      </div>

      <div className="grid items-start gap-4 @min-[48rem]:grid-cols-[minmax(0,1fr)_330px] @min-[64rem]:grid-cols-[minmax(0,1fr)_390px]">
        <section className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-3 sm:p-4">
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-48 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                ref={searchRef}
                aria-label="Search or scan items"
                autoComplete="off"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setFeedback("");
                }}
                placeholder={"Search " + catalog.toLowerCase() + " or scan a barcode"}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.repeat &&
                    !event.nativeEvent.isComposing &&
                    search.trim()
                  ) {
                    event.preventDefault();
                    scanItem();
                  }
                }}
                className="h-11 w-full rounded-lg border border-border bg-background pl-10 pr-3 outline-none focus:border-primary"
              />
            </label>
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                className="rounded-lg px-3 hover:bg-muted"
                onClick={() => {
                  setSearch("");
                  searchRef.current?.focus();
                }}
              >
                <X className="h-4 w-4" />
              </button>
            )}
            <select
              aria-label="Category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="h-11 min-w-0 max-w-full rounded-lg border border-border bg-background px-3 outline-none focus:border-primary"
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

          <p role="status" className="break-words text-sm font-medium text-primary empty:hidden">
            {feedback}
          </p>
          {filteredMenu.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
              No available {itemLabel.toLowerCase()}s match this search.
              {(search || categoryId !== "all") && (
                <button
                  type="button"
                  className="mx-auto mt-2 block font-medium text-primary underline"
                  onClick={() => {
                    setSearch("");
                    setCategoryId("all");
                    searchRef.current?.focus();
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            menuSections.map(({ key, title, items }) => (
              <div key={key} className="space-y-3">
                {title && <h3 className="font-semibold">{title}</h3>}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
                  {items.map((item) => {
                    const imageUrl = resolveCustomerImageUrl(item.imageUrl);
                    const available = remainingUnits(item, units);
                    const inCart = units.get(item.id) ?? 0;
                    return (
                      <button
                        type="button"
                        key={item.id}
                        aria-label={
                          "Add " +
                          getMenuItemName(item, language) +
                          (item.sku ? " · " + item.sku : "")
                        }
                        disabled={available === 0}
                        onClick={() => selectItem(item)}
                        className="overflow-hidden rounded-xl border border-border bg-background text-left transition hover:border-primary hover:shadow-sm disabled:opacity-60"
                      >
                        <div className="relative h-24 bg-muted">
                          {inCart > 0 && (
                            <span className="absolute right-2 top-2 rounded-full bg-primary px-2 py-1 text-xs font-semibold text-primary-foreground">
                              {inCart} in order
                            </span>
                          )}
                          {imageUrl ? (
                            <BrandImage
                              src={imageUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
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
                          {item.sku && (
                            <p className="break-all font-mono text-xs text-muted-foreground">
                              {item.sku}
                            </p>
                          )}
                          <div className="mt-2 flex items-center justify-between text-sm">
                            <span className="font-semibold text-primary">
                              {formatCurrency(Number(item.price))}
                            </span>
                            {item.hasStockTracking && (
                              <span className="text-xs text-muted-foreground">
                                {available} left
                              </span>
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

        <aside
          ref={orderRef}
          tabIndex={-1}
          aria-label="Current order"
          className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 @min-[48rem]:sticky @min-[48rem]:top-0 @min-[48rem]:max-h-[calc(100dvh-7rem-var(--demo-notice-height,0px))] @min-[48rem]:overflow-y-auto"
        >
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <ShoppingCart className="h-5 w-5" /> Current order
            </h2>
            <button
              type="button"
              className="p-2 text-sm font-medium text-primary"
              onClick={() => {
                searchRef.current?.focus();
                searchRef.current?.select();
              }}
            >
              Find items
            </button>
          </div>

          {cart.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
              Select {itemLabel.toLowerCase()}s to begin.
            </div>
          ) : (
            <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {cart.map((item) => (
                <div key={item.cartId} className="rounded-lg border border-border p-3">
                  <div className="flex justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words font-medium">{item.name}</p>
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
                      aria-label={"Edit " + item.name}
                      className="min-h-10 shrink-0 px-1 text-sm font-medium text-primary"
                      onClick={() => {
                        const product = itemIndex.get(item.menuItemId);
                        if (product) setSelection({ item: product, line: item });
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={"Remove " + item.name}
                      onClick={() => updateQuantity(item, -item.quantity)}
                      className="min-h-10 shrink-0 px-2 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex items-center rounded-lg border border-border">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => updateQuantity(item, -1)}
                        className="p-3 hover:bg-muted"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-8 text-center text-sm">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => updateQuantity(item, 1)}
                        className="p-3 hover:bg-muted"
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
            {isAdmin && <CustomerPicker value={profile} onChange={setProfile} />}
            {orderType === "DINE_IN" && tableError && (
              <div role="alert" className="text-sm text-destructive">
                Tables could not be loaded. Other order types are available.{" "}
                <button type="button" className="underline" onClick={() => setTableAttempt(value => value + 1)}>Retry tables</button>
              </div>
            )}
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
              <div className="block text-sm font-medium">
                <label htmlFor="order-customer-name">Customer name</label>
                {orderType === "TAKEAWAY" && !customerName && (
                  <button
                    type="button"
                    className="ml-3 text-sm font-medium text-primary"
                    onClick={() => setCustomerName("Walk-in")}
                  >
                    Use walk-in customer
                  </button>
                )}
                <input
                  id="order-customer-name"
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  maxLength={120}
                  className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 font-normal"
                />
              </div>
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
                    step="0.01"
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
              <span className="text-muted-foreground">
                Subtotal · {itemCount} {itemCount === 1 ? "item" : "items"}
              </span>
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

          {!online && (
            <p role="status" className="text-sm text-muted-foreground">
              Keep this draft open. Nothing will be sent automatically when the connection returns.
            </p>
          )}
          <button
            type="button"
            disabled={!online || submitting || cart.length === 0}
            onClick={() => void submitOrder()}
            className="flex h-12 w-full items-center justify-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Creating order...
              </>
            ) : !online ? (
              "Reconnect to create order"
            ) : (
              "Create order"
            )}
          </button>
        </aside>
      </div>

      {itemCount > 0 && !selection && (
        <div className="sticky bottom-0 z-10 bg-background py-2 @min-[48rem]:hidden">
          <button
            type="button"
            onClick={() => {
              orderRef.current?.focus({ preventScroll: true });
              orderRef.current?.scrollIntoView({ block: "start" });
            }}
            className="flex min-h-12 w-full items-center justify-between rounded-xl bg-primary px-4 font-semibold text-primary-foreground shadow-lg"
          >
            <span>View order ({itemCount})</span>
            <span>{formatCurrency(total)}</span>
          </button>
        </div>
      )}
      {selection && (
        <ManualItemDialog
          item={selection.item}
          line={selection.line}
          orderType={orderType}
          maxQuantity={remainingUnits(selection.item, units, selection.line)}
          onClose={() => setSelection(null)}
          onSave={(line) => {
            setCart((current) =>
              selection.line
                ? current.map((entry) => (entry.cartId === line.cartId ? line : entry))
                : [...current, line],
            );
            setFeedback("");
            setSelection(null);
          }}
        />
      )}
    </fieldset>
  );
}
