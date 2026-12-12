import { useLayoutEffect } from "react";
import { getTableById } from "../../api/tableApi";
import { useCustomerCart } from "./CustomerCartContext";
import { customerDraftKey, type CustomerDraftIdentity } from "./customerDrafts";
import { getErrorMessage } from "../../utils/errors";

// Every route that can authorize ordering resolves its own requested identity.
// The page-local cancellation and provider-wide epoch protect both unmounts and
// overlapping loads. Menu/order refreshes never write this selected identity.
export function useCustomerTableSelection(identity: CustomerDraftIdentity | null) {
  const {
    store,
    identity: selected,
    table,
    orderingReady,
    selectionError,
    cartLocked,
  } = useCustomerCart();
  const key = identity ? customerDraftKey(identity) : null;
  useLayoutEffect(() => {
    if (!key || !identity) return;
    let active = true;
    const resolve = async () => {
      const epoch = store.select(identity);
      try {
        const result = identity.tableId ? await getTableById(identity.tableId) : null;
        if (active) store.resolveSelection(epoch, result);
      } catch (error) {
        if (active)
          store.rejectSelection(
            epoch,
            getErrorMessage(error, "Unable to validate this table. Scan the QR again."),
          );
      }
    };
    void resolve();
    const restored = (event: PageTransitionEvent) => {
      // Let the provider merge newer same-tab storage before this route starts
      // validation, regardless of listener registration order.
      if (event.persisted)
        void Promise.resolve().then(() => {
          if (active) void resolve();
        });
    };
    window.addEventListener("pageshow", restored);
    return () => {
      active = false;
      window.removeEventListener("pageshow", restored);
    };
    // Primitive key captures the tab's ordering identity; delivery billing TTL
    // must not replace a customer's draft. Object reference changes are irrelevant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, store]);
  const matches = Boolean(key && selected && customerDraftKey(selected) === key);
  return {
    ready: matches && orderingReady,
    editable: matches && orderingReady && !cartLocked,
    table: matches && table?.id === identity?.tableId ? table : null,
    error: matches || !selected ? selectionError : "",
    key,
  };
}
