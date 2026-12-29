import { LEGACY_BOX_FEE } from "../../../shared/legacyBoxFee";
import { useOrderingShop } from "../usePublicShop";
import { CustomerDraftReview } from "../components/CustomerDraftReview";
import { Globe, Search, ShoppingCart } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useLanguage } from "../../../contexts/LanguageContext";
import { listPublicActiveTableOrders } from "../../../api/orderApi";
import { useCustomerTableSelection } from "../useCustomerTableSelection";
import type { Category, MenuItem } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";
import { useCustomerCart } from "../CustomerCartContext";
import { getMenuItemName, shouldApplyBoxFee, toCartItem } from "../customerTypes";
import { getDeliverySession } from "../deliverySession";
import { getCustomerMenuDetailPath, syncCustomerOrderSession } from "../customerSessionOrders";
import { BottomNav } from "../components/BottomNav";
import { CategoryPill } from "../components/CategoryPill";
import { CustomerEmptyState } from "../components/CustomerEmptyState";
import { CustomerFoodCard } from "../components/CustomerFoodCard";
import { CustomerLoadingSkeleton } from "../components/CustomerLoadingSkeleton";
import { CustomerShell } from "../components/CustomerShell";
import { MenuViewToggle } from "../../../shared/ui/MenuViewToggle";
import { useMenuViewPreference } from "../../../utils/menuViewPreference";
import type { CustomerOrderType } from "../customerTypes";
import { createAppSocket, destroyAppSocket } from "../../../lib/socket";
import { getCustomerText } from "../customerI18n";
import { invalidateCustomerMenuCache, loadCustomerMenu } from "../customerMenuStore";

const TODAY_SPECIALS_CATEGORY_ID = "__today_specials__";
const buildMenuItemSearchText = (item: MenuItem, category?: Category) =>
  [
    item.nameEn,
    item.nameMy,
    item.nameTh,
    item.descriptionEn,
    item.descriptionMy,
    item.descriptionTh,
    category?.nameEn,
    category?.nameMy,
    category?.nameTh,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

export function CustomerMenuPage() {
  const shop = useOrderingShop();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const tableId = searchParams.get("tableId");
  const orderModeParam = searchParams.get("orderMode") as CustomerOrderType | null;
  const isDeliveryRoute = location.pathname.startsWith("/delivery");
  const { store, addToCart, cart, cartCount, orderMode, orderSource } = useCustomerCart();
  const { language, setLanguage } = useLanguage();
  const [categories, setCategories] = useState<Category[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [dailySpecialIds, setDailySpecialIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useMenuViewPreference(
    "pos-platform.customer.menuView.v1",
    "list",
  );
  const menuReloadTimerRef = useRef<number | null>(null);
  const categoryNameById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  );

  const handleLanguageToggle = () => {
    const order = ["EN", "TH", "MM"] as const;
    const index = order.indexOf(language);
    setLanguage(order[(index + 1) % order.length]);
  };

  const selectedMode =
    orderModeParam === "DINE_IN" || orderModeParam === "TAKEAWAY" || orderModeParam === "DELIVERY"
      ? orderModeParam
      : isDeliveryRoute
        ? "DELIVERY"
        : "TAKEAWAY";
  const selectedSource =
    selectedMode === "DELIVERY" || (isDeliveryRoute && selectedMode === "TAKEAWAY")
      ? "DELIVERY"
      : "TABLE";
  const deliverySessionId = useMemo(
    () => (selectedMode === "DELIVERY" ? getDeliverySession().id : null),
    [selectedMode],
  );
  const selection = useCustomerTableSelection({
    mode: selectedMode,
    source: selectedSource,
    tableId: selectedSource === "TABLE" ? tableId : null,
    deliverySessionId,
  });
  const table = selection.table;
  const menuGeneration = useRef(0);
  const invalidateMenuLoad = useCallback(() => {
    menuGeneration.current++;
  }, []);
  const load = useCallback(async (options: { force?: boolean; showLoading?: boolean } = {}) => {
    const generation = ++menuGeneration.current;
    if (options.showLoading !== false) setLoading(true);
    try {
      const menuData = await loadCustomerMenu({ force: options.force });
      if (generation !== menuGeneration.current) return;
      setDailySpecialIds(new Set(menuData.dailySpecialIds ?? []));
      setCategories(
        (menuData.categories ?? []).filter(
          (item) => item.isActive !== false,
        ),
      );
      setMenuItems((menuData.items ?? []).filter((item) => item.isActive !== false));
    } catch (error) {
      if (generation !== menuGeneration.current) return;
      if (options.showLoading !== false) {
        setCategories([]);
        setMenuItems([]);
      }
      toast.error(getErrorMessage(error, "Unable to load customer menu"));
    } finally {
      if (generation === menuGeneration.current && options.showLoading !== false) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    return invalidateMenuLoad;
  }, [load, invalidateMenuLoad]);
  useEffect(() => {
    if (!selection.ready || selectedMode !== "DINE_IN" || !tableId) return;
    let active = true;
    void listPublicActiveTableOrders(tableId)
      .then((orders) => {
        if (!active || store.getState().activeKey !== selection.key) return;
        if (orders.some((order) => order.tableId !== tableId))
          throw Error("Returned orders do not belong to this table.");
        syncCustomerOrderSession(
          { mode: "DINE_IN", tableId, tableName: table?.name, source: "TABLE" },
          orders,
        );
      })
      .catch((error) => {
        if (active) toast.error(getErrorMessage(error, "Unable to refresh table orders"));
      });
    return () => {
      active = false;
    };
  }, [selection.ready, selection.key, selectedMode, tableId, table?.name, store]);
  useEffect(() => {
    const socket = createAppSocket({ label: "customer-menu", audience: "customer" });
    socket.on("menu-updated", () => {
      if (menuReloadTimerRef.current != null) window.clearTimeout(menuReloadTimerRef.current);
      menuReloadTimerRef.current = window.setTimeout(() => {
        invalidateCustomerMenuCache();
        void load({ force: true, showLoading: false });
        menuReloadTimerRef.current = null;
      }, 250);
    });
    socket.connect();
    return () => {
      if (menuReloadTimerRef.current != null) window.clearTimeout(menuReloadTimerRef.current);
      invalidateMenuLoad();
      destroyAppSocket(socket);
    };
  }, [load, invalidateMenuLoad]);

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return menuItems.filter((item) => {
      const matchesCategory =
        selectedCategory === TODAY_SPECIALS_CATEGORY_ID
          ? dailySpecialIds.has(item.id)
          : !selectedCategory || item.categoryId === selectedCategory;
      const searchable = buildMenuItemSearchText(item, categoryNameById.get(item.categoryId));
      return matchesCategory && (!query || searchable.includes(query));
    });
  }, [categoryNameById, dailySpecialIds, menuItems, searchQuery, selectedCategory]);

  const todaySpecialItems = useMemo(
    () => menuItems.filter((item) => dailySpecialIds.has(item.id)),
    [dailySpecialIds, menuItems],
  );

  const regularMenuItems = useMemo(
    () => filteredItems.filter((item) => !dailySpecialIds.has(item.id)),
    [dailySpecialIds, filteredItems],
  );

  const addSingle = (item: MenuItem) => {
    if (!selection.editable) {
      toast.error(
        selection.error || "Wait for table validation or resolve the pending order first.",
      );
      return;
    }
    if (tableId && table && !table.isActive) {
      toast.error(getCustomerText(language, "tableClosedOrdering", { table: table.name }));
      return;
    }

    const hasAddOnChoices = item.allowAddOns === true && item.hasActiveAddOns === true;
    const hasModifierChoices = item.allowModifiers === true && item.hasActiveModifiers === true;

    if (hasAddOnChoices || hasModifierChoices) {
      toast.error(getCustomerText(language, "selectOptionsBeforeAdding"));
      navigate(getMenuDetailPath(item.id));
      return;
    }
    if (item.hasStockTracking && item.stock != null) {
      const currentCartQty = cart
        .filter((cartItem) => cartItem.menuItemId === item.id)
        .reduce((sum, cartItem) => sum + cartItem.quantity, 0);
      const stock = Number(item.stock);

      if (currentCartQty >= stock) {
        toast.error(getCustomerText(language, "onlyLeftInStock", { count: stock }));
        return;
      }
    }

    addToCart(toCartItem(item, 1, undefined, [], [], language, orderMode));
    toast.success(
      getCustomerText(language, "addedToCart", { name: getMenuItemName(item, language) }),
    );
  };

  const getMenuDetailPath = (itemId: string) =>
    getCustomerMenuDetailPath(
      {
        mode: orderMode,
        source: orderSource,
        tableId,
      },
      itemId,
    );

  const tableLabel = !selection.ready
    ? selection.error
      ? "Table unavailable"
      : "Validating table…"
    : orderMode === "DELIVERY"
      ? getCustomerText(language, "delivery")
      : orderSource === "DELIVERY"
        ? getCustomerText(language, "takeaway")
        : orderMode === "TAKEAWAY"
          ? getCustomerText(language, "takeaway")
          : (table?.name ??
            (tableId
              ? getCustomerText(language, "selectedTable")
              : getCustomerText(language, "takeaway")));
  const getDisplayPrice = (item: MenuItem) =>
    Number(item.price) +
    (shouldApplyBoxFee(orderMode) && item.boxFeeEnabled
      ? Number(item.boxFee ?? LEGACY_BOX_FEE)
      : 0);

  return (
    <CustomerShell>
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 shadow-sm backdrop-blur">
        <div className="px-4 py-4">
          <div className="mb-4 space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {shop.name}
            </p>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <h1 className="min-w-0 shrink text-xl font-bold text-foreground">
                {getCustomerText(language, "orderMenu")}
              </h1>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={!selection.ready}
                  onClick={() => navigate("/customer/cart")}
                  className="relative flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
                  aria-label={getCustomerText(language, "openCart")}
                >
                  <ShoppingCart className="h-5 w-5" />
                  {cartCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
                      {cartCount > 99 ? "99+" : cartCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleLanguageToggle}
                  className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted"
                  aria-label={getCustomerText(language, "changeLanguage")}
                >
                  <Globe className="h-3.5 w-3.5" />
                  {language}
                </button>
                <span className="max-w-[120px] truncate rounded-full bg-primary/10 px-3 py-1 text-sm text-primary">
                  {tableLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={getCustomerText(language, "searchMenuPlaceholder")}
                className="w-full rounded-xl border border-border bg-input-background py-3 pl-10 pr-4 text-base focus:outline-none focus:ring-2 focus:ring-primary sm:text-sm"
              />
            </div>
            <MenuViewToggle value={viewMode} onChange={setViewMode} />
          </div>
        </div>

        <div className="overflow-x-auto px-4 pb-3">
          <div className="flex gap-2">
            <CategoryPill
              label={getCustomerText(language, "all")}
              active={selectedCategory === null}
              onClick={() => setSelectedCategory(null)}
            />
            {todaySpecialItems.length > 0 && (
              <CategoryPill
                label={getCustomerText(language, "todaysSpecials")}
                active={selectedCategory === TODAY_SPECIALS_CATEGORY_ID}
                onClick={() => setSelectedCategory(TODAY_SPECIALS_CATEGORY_ID)}
              />
            )}
            {categories.map((category) => (
              <CategoryPill
                key={category.id}
                label={category.nameEn}
                active={selectedCategory === category.id}
                onClick={() => setSelectedCategory(category.id)}
              />
            ))}
          </div>
        </div>
      </header>
      {tableId && table && !table.isActive && (
        <div className="mx-4 mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {table.availabilitySource === "AUTO" && table.schedule?.opensAt
            ? getCustomerText(language, "unavailableTableHours", {
                table: table.name,
                hours:
                  table.schedule.opensAt +
                  " – " +
                  table.schedule.closesAt +
                  " (" +
                  table.schedule.timeZone +
                  ")",
              })
            : getCustomerText(language, "tableClosedOrdering", { table: table.name })}
        </div>
      )}

      {selection.error && (
        <p role="alert" className="m-4 text-destructive">
          {selection.error}
        </p>
      )}
      <CustomerDraftReview />
      {loading || !selection.ready ? (
        <CustomerLoadingSkeleton />
      ) : menuItems.length === 0 ? (
        <CustomerEmptyState
          title={getCustomerText(language, "noMenuAvailable")}
          description={getCustomerText(language, "menuNotReady")}
        />
      ) : (
        <main className="px-4 py-5">
          {selectedCategory === null && !searchQuery && todaySpecialItems.length > 0 && (
            <section className="mb-7">
              <div className="mb-4 flex items-end justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">
                    {getCustomerText(language, "todaysSpecials")}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {getCustomerText(language, "availableTodayOnly")}
                  </p>
                </div>
              </div>
              <div
                className={
                  viewMode === "grid" ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : "space-y-2"
                }
              >
                {todaySpecialItems.map((item) => (
                  <CustomerFoodCard
                    shopName={shop.name}
                    key={item.id}
                    item={item}
                    onAddToCart={addSingle}
                    onClick={() => navigate(getMenuDetailPath(item.id))}
                    isSpecial
                    viewMode={viewMode}
                    displayPrice={getDisplayPrice(item)}
                  />
                ))}
              </div>
            </section>
          )}

          <section>
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">
                  {selectedCategory === TODAY_SPECIALS_CATEGORY_ID
                    ? getCustomerText(language, "todaysSpecials")
                    : selectedCategory
                      ? (() => {
                          const cat = categories.find((c) => c.id === selectedCategory);
                          if (!cat) return getCustomerText(language, "menuTitle");
                          return cat.nameEn;
                        })()
                      : searchQuery
                        ? getCustomerText(language, "searchResults")
                        : getCustomerText(language, "regularMenu")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {getCustomerText(language, "itemCount", {
                    count:
                      selectedCategory === null && !searchQuery
                        ? regularMenuItems.length
                        : filteredItems.length,
                  })}
                </p>
              </div>
            </div>
            {(selectedCategory === null && !searchQuery ? regularMenuItems : filteredItems)
              .length === 0 ? (
              <CustomerEmptyState
                title={getCustomerText(language, "noItemsFound")}
                description={getCustomerText(language, "tryAnotherSearch")}
              />
            ) : (
              <div
                className={
                  viewMode === "grid" ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : "space-y-2"
                }
              >
                {(selectedCategory === null && !searchQuery ? regularMenuItems : filteredItems).map(
                  (item) => (
                    <CustomerFoodCard
                      shopName={shop.name}
                      key={item.id}
                      item={item}
                      onAddToCart={addSingle}
                      onClick={() => navigate(getMenuDetailPath(item.id))}
                      isSpecial={dailySpecialIds.has(item.id)}
                      viewMode={viewMode}
                      displayPrice={getDisplayPrice(item)}
                    />
                  ),
                )}
              </div>
            )}
          </section>
        </main>
      )}

      <BottomNav />
    </CustomerShell>
  );
}
