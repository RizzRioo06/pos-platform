import type { ManualOrderPayload } from "../../api/orderApi";

export interface ManualOrderIntent {
  key: string;
  payload: ManualOrderPayload;
  startedAt: number;
  total: number;
  lines: string[];
}

export type Recovery = { intent: ManualOrderIntent; persisted: boolean } | "review" | null;

export function recoverySlot(
  deploymentId: string,
  apiUrl: string,
  generation: string,
  actorId: string,
) {
  return "pos-platform.manual.v1." + JSON.stringify([deploymentId, apiUrl, generation, actorId]);
}

// Never persist customer details as plaintext, even on a shared till. An encrypted
// copy is usable only in the original login, deployment, demo generation and tab.
async function sessionKey(slot: string, token: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([slot, token]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const reviewMarker = "check-orders";

export async function saveIntent(slot: string, token: string, intent: ManualOrderIntent) {
  try {
    // On insecure LAN browsers Web Crypto can be absent. Keep only a warning
    // across reloads there, and keep the full retry in memory on the open screen.
    window.sessionStorage.setItem(slot, reviewMarker);
    const key = await sessionKey(slot, token);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = new TextEncoder().encode(JSON.stringify(intent));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes);
    window.sessionStorage.setItem(
      slot,
      JSON.stringify([Array.from(iv), Array.from(new Uint8Array(data))]),
    );
    return true;
  } catch {
    return false;
  }
}

export async function readIntent(slot: string, token: string): Promise<Recovery> {
  let raw;
  try {
    raw = window.sessionStorage.getItem(slot);
  } catch {
    return null; // Storage-restricted WebViews can still submit and retry in memory.
  }
  if (!raw) return null;
  if (raw === reviewMarker) return "review";
  try {
    const [iv, data] = JSON.parse(raw);
    if (!Array.isArray(iv) || iv.length !== 12 || !Array.isArray(data)) return "review";
    const key = await sessionKey(slot, token);
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: Uint8Array.from(iv) },
      key,
      Uint8Array.from(data),
    );
    const intent: ManualOrderIntent = JSON.parse(new TextDecoder().decode(bytes));
    if (
      !intent.key.startsWith("manual-order-") ||
      !intent.payload.items.length ||
      !Array.isArray(intent.lines) ||
      !Number.isFinite(intent.total) ||
      !Number.isFinite(intent.startedAt)
    )
      return "review";
    return { intent, persisted: true };
  } catch {
    // Expired login, changed browser capabilities, or damaged storage.
    return "review";
  }
}

export function forgetIntent(slot: string) {
  try {
    window.sessionStorage.removeItem(slot);
  } catch {
    // Storage can be blocked between requests. Never replay to clear a warning.
  }
}

// Only an explicit application rejection of the first attempt unlocks editing.
// A timeout, gateway response or idempotency conflict can follow a committed sale.
export function wasRejected(error: unknown) {
  const response = (
    error as { response?: { status: number; data?: { success?: boolean; code?: string } } } | null
  )?.response;
  return (
    !!response &&
    response.data?.success === false &&
    [400, 404, 409, 422].includes(response.status) &&
    !String(response.data.code).startsWith("IDEMPOTENCY_")
  );
}
