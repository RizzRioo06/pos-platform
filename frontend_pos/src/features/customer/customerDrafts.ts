import type { CreateOrderPayload } from "../../api/orderApi";
import type { RestaurantTable } from "../../types/domain";
import type { CustomerCartItem, CustomerOrderType } from "./customerTypes";
import type { CustomerOrderSource } from "./customerSessionOrders";

export interface CustomerDraftIdentity {
  mode: CustomerOrderType;
  source: CustomerOrderSource;
  tableId: string | null;
  deliverySessionId?: string | null;
}
export const customerDraftKey = (identity: CustomerDraftIdentity) =>
  // Delivery-session TTL is an existing billing/grouping rule; it must not
  // discard a customer's unsubmitted delivery cart. The tab owns that draft.
  JSON.stringify([identity.mode, identity.source, identity.tableId]);

export interface PendingCustomerOrder {
  key: string;
  payload: CreateOrderPayload;
  items: CustomerCartItem[];
  createdAt: string;
}
export interface CustomerDraft {
  identity: CustomerDraftIdentity;
  items: CustomerCartItem[];
  revision: number;
  label: string;
  pending?: PendingCustomerOrder;
}
interface DraftState {
  activeKey: string | null;
  drafts: Record<string, CustomerDraft>;
  epoch: number;
  status: "loading" | "ready" | "error";
  table: RestaurantTable | null;
  error: string;
}
export interface CustomerDraftSnapshot {
  key: string;
  revision: number;
  epoch: number;
  identity: CustomerDraftIdentity;
  table: RestaurantTable | null;
  items: CustomerCartItem[];
}

const createSecureUuid = () => {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID();
  if (typeof cryptoApi?.getRandomValues !== "function") {
    throw new Error("Secure order IDs are unavailable in this browser. Update Android System WebView and try again.");
  }

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;
const STORAGE_KEY = "pos-platform.customer.drafts.v1";
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const validBinding = (identity: CustomerDraftIdentity, payload: CreateOrderPayload) => {
  if (payload.orderType === "DINE_IN") {
    return (
      identity.mode === "DINE_IN" &&
      Boolean(identity.tableId) &&
      payload.tableId === identity.tableId
    );
  }
  // Older frozen takeaway requests carry no table ID. Retain them unchanged
  // so their idempotency keys can still resolve an already accepted order.
  return !payload.tableId || payload.tableId === identity.tableId;
};

// One store per React provider/browser tab, never one store or key per table on
// the server. Persist frozen submissions BEFORE POST, without automatic replay.
export class CustomerDraftStore {
  private state: DraftState = {
    activeKey: null,
    drafts: {},
    epoch: 0,
    status: "loading",
    table: null,
    error: "",
  };
  private listeners = new Set<() => void>();
  private persistenceError = "";
  private flights = new Set<string>();
  private storage: StorageLike;
  constructor(storage: StorageLike) {
    this.storage = storage;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved.version !== 1 || !saved.drafts || typeof saved.drafts !== "object") throw Error();
        for (const [key, draft] of Object.entries(saved.drafts) as [string, CustomerDraft][]) {
          if (
            !draft.identity ||
            customerDraftKey(draft.identity) !== key ||
            !Array.isArray(draft.items) ||
            !Number.isInteger(draft.revision) ||
            (draft.pending &&
              (!draft.pending.key ||
                !draft.pending.payload ||
                !validBinding(draft.identity, draft.pending.payload)))
          )
            throw Error();
        }
        this.state = {
          ...this.state,
          drafts: saved.drafts,
          activeKey: saved.activeKey in saved.drafts ? saved.activeKey : null,
        };
      }
    } catch {
      this.persistenceError =
        "Saved order data could not be read. Ask staff to reconcile pending orders before ordering.";
      this.state = { ...this.state, status: "error", error: this.persistenceError };
    }
  }
  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private commit(
    next: DraftState,
    strict = false,
    failureMessage = "Unable to save the order state safely. Keep this page open and ask staff to reconcile the retained request.",
  ) {
    if (this.persistenceError) throw Error(this.persistenceError);
    try {
      this.storage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: 1, activeKey: next.activeKey, drafts: next.drafts }),
      );
    } catch {
      if (strict) throw Error(failureMessage);
      // Keep drafts in memory if storage is full. Submission still fails closed.
    }
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }
  active = () => (this.state.activeKey ? this.state.drafts[this.state.activeKey] : undefined);
  restore = () => {
    // A cached document must not overwrite edits from a newer document in the
    // same tab. Merge newer revisions before revalidating its URL's table.
    const latest = new CustomerDraftStore(this.storage);
    if (latest.persistenceError) {
      this.persistenceError = latest.persistenceError;
      this.state = { ...this.state, status: "error", error: latest.persistenceError };
      this.listeners.forEach((listener) => listener());
      return false;
    }
    const drafts = { ...latest.state.drafts };
    for (const [key, draft] of Object.entries(this.state.drafts)) {
      const saved = drafts[key];
      if (
        saved &&
        saved.revision === draft.revision &&
        (JSON.stringify(saved.items) !== JSON.stringify(draft.items) ||
          (saved.pending &&
            draft.pending &&
            JSON.stringify(saved.pending) !== JSON.stringify(draft.pending)))
      ) {
        this.persistenceError =
          "Two versions of this draft need review. Keep this page open and ask staff to reconcile them.";
        this.state = { ...this.state, status: "error", error: this.persistenceError };
        this.listeners.forEach((listener) => listener());
        return false; // Preserve both memory and storage; never merge or erase.
      }
      if (!drafts[key] || draft.revision > drafts[key].revision) drafts[key] = draft;
    }
    this.state = {
      ...this.state,
      drafts,
      table: null,
      status: "loading",
      epoch: this.state.epoch + 1,
    };
    this.listeners.forEach((listener) => listener());
    return true;
  };
  select = (identity: CustomerDraftIdentity) => {
    if (this.persistenceError) return this.state.epoch;
    const key = customerDraftKey(identity);
    const draft = this.state.drafts[key] ?? {
      identity: copy(identity),
      items: [],
      revision: 0,
      label: "",
    };
    this.commit({
      ...this.state,
      activeKey: key,
      drafts: { ...this.state.drafts, [key]: draft },
      epoch: this.state.epoch + 1,
      status: "loading",
      table: null,
      error: "",
    });
    return this.state.epoch;
  };
  resolveSelection = (epoch: number, table: RestaurantTable | null) => {
    if (epoch !== this.state.epoch || this.persistenceError) return false;
    const draft = this.active();
    if (!draft) return false;
    if (draft.identity.tableId && (!table || table.id !== draft.identity.tableId)) {
      this.rejectSelection(
        epoch,
        "The table link and returned table do not match. Scan the QR again.",
      );
      return false;
    }
    const closed = Boolean(
      (draft.identity.mode === "DINE_IN" || draft.identity.tableId) && !table?.isActive,
    );
    this.commit({
      ...this.state,
      table,
      status: closed ? "error" : "ready",
      error: closed ? "This table is currently closed for ordering." : "",
      drafts: {
        ...this.state.drafts,
        [this.state.activeKey!]: { ...draft, label: table?.name ?? draft.identity.mode },
      },
    });
    return !closed;
  };
  rejectSelection = (epoch: number, error: string) => {
    if (epoch !== this.state.epoch || this.persistenceError) return;
    this.commit({ ...this.state, status: "error", table: null, error });
  };
  update = (
    change: (items: CustomerCartItem[]) => CustomerCartItem[],
    expectedKey = this.state.activeKey,
  ) => {
    if (expectedKey !== this.state.activeKey) return false;
    const draft = this.active();
    if (!draft || draft.pending || this.state.status !== "ready") return false;
    this.commit({
      ...this.state,
      drafts: {
        ...this.state.drafts,
        [this.state.activeKey!]: {
          ...draft,
          items: change(draft.items),
          revision: draft.revision + 1,
        },
      },
    });
    return true;
  };
  snapshot = (): CustomerDraftSnapshot => {
    const draft = this.active();
    if (
      !draft ||
      this.state.status !== "ready" ||
      (draft.identity.mode === "DINE_IN" && this.state.table?.id !== draft.identity.tableId)
    )
      throw Error(
        this.state.error || "Wait for the correct table to finish loading before ordering.",
      );
    return copy({
      key: this.state.activeKey!,
      revision: draft.revision,
      epoch: this.state.epoch,
      identity: draft.identity,
      table: this.state.table,
      items: draft.items,
    });
  };
  matches = (snapshot: CustomerDraftSnapshot) =>
    this.state.status === "ready" &&
    this.state.activeKey === snapshot.key &&
    this.state.epoch === snapshot.epoch &&
    this.active()?.revision === snapshot.revision;
  freeze = (snapshot: CustomerDraftSnapshot, payload: CreateOrderPayload): PendingCustomerOrder => {
    if (!this.matches(snapshot))
      throw Error("The table or cart changed. Review the order before submitting.");
    const missingTableContext =
      payload.orderType === "TAKEAWAY" && snapshot.identity.tableId !== (payload.tableId ?? null);
    if (!validBinding(snapshot.identity, payload) || missingTableContext || !snapshot.items.length)
      throw Error("The submitted order does not match this table draft.");
    const draft = this.active()!;
    if (draft.pending) return draft.pending;
    const pending = copy({
      key: createSecureUuid(),
      payload,
      items: snapshot.items,
      createdAt: new Date().toISOString(),
    });
    this.commit(
      { ...this.state, drafts: { ...this.state.drafts, [snapshot.key]: { ...draft, pending } } },
      true,
      "Unable to save this order safely. No request was sent; keep this page open and ask staff for help.",
    );
    return pending;
  };
  acquire = (key: string) => {
    if (this.flights.has(key)) return false;
    this.flights.add(key);
    return true;
  };
  release = (key: string) => {
    this.flights.delete(key);
  };
  // Only call rejectPending for a definitive first-attempt validation rejection.
  // A failed retry never permits editing/rekeying an uncertain accepted order.
  rejectPending = (draftKey: string, intentKey: string) => {
    const draft = this.state.drafts[draftKey];
    if (!draft || draft.pending?.key !== intentKey) return false;
    this.commit(
      {
        ...this.state,
        drafts: {
          ...this.state.drafts,
          [draftKey]: { ...draft, pending: undefined, revision: draft.revision + 1 },
        },
      },
      true,
    );
    return true;
  };
  complete = (draftKey: string, intentKey: string) => {
    const draft = this.state.drafts[draftKey];
    if (!draft || draft.pending?.key !== intentKey) return false;
    this.commit(
      {
        ...this.state,
        drafts: {
          ...this.state.drafts,
          [draftKey]: {
            ...draft,
            items: [],
            pending: undefined,
            revision: draft.revision + 1,
          },
        },
      },
      true,
    );
    return true;
  };
  transfer = (sourceKey: string, sourceRevision: number, destination: CustomerDraftSnapshot) => {
    const source = this.state.drafts[sourceKey];
    const target = this.active();
    if (
      !this.matches(destination) ||
      sourceKey === destination.key ||
      !source ||
      !target ||
      source.revision !== sourceRevision ||
      source.pending ||
      target.pending ||
      target.items.length ||
      source.identity.mode !== "DINE_IN" ||
      target.identity.mode !== "DINE_IN"
    )
      return false;
    this.commit(
      {
        ...this.state,
        drafts: {
          ...this.state.drafts,
          [sourceKey]: { ...source, items: [], revision: source.revision + 1 },
          [destination.key]: {
            ...target,
            items: copy(source.items),
            revision: target.revision + 1,
          },
        },
      },
      true,
    );
    return true;
  };
}
