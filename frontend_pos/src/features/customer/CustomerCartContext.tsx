import {
  createContext,
  useCallback,
  useLayoutEffect,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { getCustomerLineTotal, type CustomerCartItem } from "./customerTypes";
import { CustomerDraftStore } from "./customerDrafts";

export interface CartStockConflict {
  menuItemId: string;
  availableQuantity: number;
  action: "REDUCE_QUANTITY" | "REMOVE_ITEM";
}

const EMPTY_CART: CustomerCartItem[] = [];
function useDraftValue(store: CustomerDraftStore) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const active = state.activeKey ? state.drafts[state.activeKey] : undefined;
  const cart = active?.items ?? EMPTY_CART;
  const identity = active?.identity;
  const orderMode = identity?.mode ?? "TAKEAWAY";
  const update = useCallback(
    (change: (items: CustomerCartItem[]) => CustomerCartItem[]) =>
      store.update(change, state.activeKey),
    [store, state.activeKey],
  );
  return useMemo(
    () => ({
      store,
      draft: active,
      draftKey: state.activeKey,
      identity,
      selectionStatus: state.status,
      selectionError: state.error,
      orderingReady: state.status === "ready",
      cartLocked: Boolean(active?.pending),
      orderMode,
      orderSource: identity?.source ?? "TABLE",
      tableId: orderMode === "DINE_IN" ? (identity?.tableId ?? null) : null,
      table: state.table,
      cart,
      savedDrafts: Object.entries(state.drafts).filter(
        ([key, draft]) => key !== state.activeKey && draft.items.length,
      ),
      addToCart: (item: CustomerCartItem) =>
        update((items) => {
          const existing = items.find(
            (entry) =>
              entry.menuItemId === item.menuItemId &&
              (entry.note ?? "") === (item.note ?? "") &&
              entry.addOnIds.join("|") === item.addOnIds.join("|") &&
              entry.modifierOptionIds.join("|") === item.modifierOptionIds.join("|"),
          );
          return existing
            ? items.map((entry) =>
                entry.cartId === existing.cartId
                  ? { ...entry, quantity: entry.quantity + item.quantity }
                  : entry,
              )
            : [...items, item];
        }),
      removeFromCart: (id: string) => update((items) => items.filter((item) => item.cartId !== id)),
      removeMenuItemsFromCart: (ids: string[]) =>
        update((items) => items.filter((item) => !ids.includes(item.menuItemId))),
      updateQuantity: (id: string, quantity: number) =>
        update((items) =>
          items.flatMap((item) =>
            item.cartId !== id ? [item] : quantity < 1 ? [] : [{ ...item, quantity }],
          ),
        ),
      clearCart: () => update(() => []),
      applyStockConflicts: (conflicts: CartStockConflict[]) =>
        update((items) => {
          let next = items;
          for (const conflict of conflicts) {
            let remaining = conflict.action === "REMOVE_ITEM" ? 0 : conflict.availableQuantity;
            next = next.flatMap((item) => {
              if (item.menuItemId !== conflict.menuItemId) return [item];
              const quantity = Math.min(item.quantity, remaining);
              remaining -= quantity;
              return quantity > 0 ? [{ ...item, quantity }] : [];
            });
          }
          return next;
        }),
      cartCount: cart.reduce((sum, item) => sum + item.quantity, 0),
      cartTotal: cart.reduce(
        (sum, item) =>
          sum +
          getCustomerLineTotal(
            { price: item.basePrice, boxFeeEnabled: item.boxFeeEnabled, boxFee: item.boxFeeAmount },
            item.quantity,
            item.addOns,
            item.modifierOptions,
            orderMode,
          ),
        0,
      ),
    }),
    [active, cart, identity, orderMode, state, store, update],
  );
}
type CustomerCartContextValue = ReturnType<typeof useDraftValue>;
const CustomerCartContext = createContext<CustomerCartContextValue | undefined>(undefined);

export function CustomerCartProvider({
  children,
  storage,
}: {
  children: ReactNode;
  storage?: Pick<Storage, "getItem" | "setItem">;
}) {
  const [store] = useState(
    () =>
      new CustomerDraftStore(
        storage ?? {
          getItem: (key) => window.sessionStorage.getItem(key),
          setItem: (key, value) => window.sessionStorage.setItem(key, value),
        },
      ),
  );
  const value = useDraftValue(store);
  useLayoutEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) store.restore();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [store]);
  return <CustomerCartContext.Provider value={value}>{children}</CustomerCartContext.Provider>;
}

export function useCustomerCart() {
  const context = useContext(CustomerCartContext);
  if (!context) throw Error("useCustomerCart must be used within CustomerCartProvider");
  return context;
}
