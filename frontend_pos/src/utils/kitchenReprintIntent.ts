import type { KitchenReprintPreview, KitchenReprintRequest, PrintJob } from "../api/printJobApi";

export interface PendingKitchenReprint {
  request: KitchenReprintRequest;
  preview: KitchenReprintPreview;
}

const createSecureUuid = () => {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID();
  if (typeof cryptoApi?.getRandomValues !== "function") {
    throw new Error("Secure IDs are unavailable in this browser. Update Android System WebView and try again.");
  }

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

// Persist only a review and its intent, never a queue to be replayed automatically.
// Separate sessions can proceed independently; rapid calls for one session cannot.
export class KitchenReprintIntents {
  private inFlight = new Set<string>();
  private storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  private uuid: () => string;
  constructor(
    storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
    uuid: () => string = createSecureUuid,
  ) {
    this.storage = storage;
    this.uuid = uuid;
  }

  private key(scope: string) {
    return `pos-platform.kitchenReprintIntent.v1:${scope}`;
  }
  pending(scope: string): PendingKitchenReprint | null {
    const raw = this.storage.getItem(this.key(scope));
    if (!raw) return null;
    const value = JSON.parse(raw) as PendingKitchenReprint;
    if (!value.request?.intentId || !value.preview?.orders?.length)
      throw new Error("Stored reprint review is invalid. Contact a manager before reprinting.");
    return value;
  }
  busy(scope: string) {
    return this.inFlight.has(scope);
  }
  private deviceId() {
    const key = "pos-platform.printClientDevice.v1";
    const existing = this.storage.getItem(key);
    if (existing) return existing;
    const id = this.uuid();
    this.storage.setItem(key, id);
    return id;
  }
  // A refreshed review retains the same intent ID, so a late older request still
  // cannot create a second job. Server-side hash checks resolve any disagreement.
  refresh(scope: string, preview: KitchenReprintPreview) {
    if (this.busy(scope)) throw new Error("The reprint request is still pending.");
    const pending = this.pending(scope);
    if (!pending) return;
    pending.preview = preview;
    pending.request.previewToken = preview.previewToken;
    this.storage.setItem(this.key(scope), JSON.stringify(pending));
  }
  resolve(scope: string, intentId?: string) {
    if (intentId && this.pending(scope)?.request.intentId !== intentId) return;
    this.storage.removeItem(this.key(scope));
  }
  async submit(
    scope: string,
    draft: Omit<KitchenReprintRequest, "intentId" | "deviceId" | "previewToken" | "confirmed">,
    preview: KitchenReprintPreview,
    send: (request: KitchenReprintRequest) => Promise<PrintJob>,
  ) {
    if (this.busy(scope)) return null;
    this.inFlight.add(scope);
    try {
      const pending = this.pending(scope) ?? {
        preview,
        request: {
          ...draft,
          previewToken: preview.previewToken,
          confirmed: true as const,
          intentId: this.uuid(),
          deviceId: this.deviceId(),
        },
      };
      // If persistence fails, no POST is made. The same body survives lost responses,
      // remounts, reloads, and normal retries, even when the live table has changed.
      this.storage.setItem(this.key(scope), JSON.stringify(pending));
      const job = await send(pending.request);
      // Do not let a different tab's successful response delete a newer intent.
      this.resolve(scope, pending.request.intentId);
      return job;
    } finally {
      this.inFlight.delete(scope);
    }
  }
}
