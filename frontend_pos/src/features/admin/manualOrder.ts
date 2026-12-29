import type { MenuItem } from "../../types/domain";
import { LEGACY_BOX_FEE } from "../../shared/legacyBoxFee";
import type { CreateOrderPayload } from "../../api/orderApi";
import type { CustomerCartItem, CustomerOrderType } from "../customer/customerTypes";

export interface ManualDeliverySession {
  id: string;
  code: string;
}

const randomId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

export const createManualOrderKey = () => `manual-order-${randomId()}`;

/** A staff-entered delivery is always a new delivery session. */
export const createManualDeliverySession = (): ManualDeliverySession => ({
  id: `manual-${randomId()}`,
  code: `M-${Math.floor(100000 + Math.random() * 900000)}`,
});

export const getManualLineUnitPrice = (item: CustomerCartItem, orderType: CustomerOrderType) =>
  item.basePrice +
  item.addOnTotal +
  item.modifierTotal +
  (orderType !== "DINE_IN" && item.boxFeeEnabled ? Number(item.boxFeeAmount ?? LEGACY_BOX_FEE) : 0);

export interface BuildManualOrderPayloadInput {
  orderType: CustomerOrderType;
  tableId?: string | null;
  tableNumber?: string | null;
  customerName?: string;
  customerPhone?: string;
  orderNote?: string;
  deliveryAddress?: string;
  deliveryLocation?: string;
  deliveryFee?: number;
  deliverySession?: ManualDeliverySession | null;
  items: CustomerCartItem[];
}

export const buildManualOrderPayload = ({
  orderType,
  tableId,
  tableNumber,
  customerName = "",
  customerPhone = "",
  orderNote = "",
  deliveryAddress = "",
  deliveryLocation = "",
  deliveryFee = 0,
  deliverySession = null,
  items,
}: BuildManualOrderPayloadInput): CreateOrderPayload => ({
  orderType,
  tableId: orderType === "DINE_IN" ? (tableId ?? null) : null,
  tableNumber: orderType === "DINE_IN" ? (tableNumber ?? null) : null,
  customerName: orderType === "DINE_IN" ? null : customerName.trim() || null,
  customerPhone: orderType === "DELIVERY" ? customerPhone.trim() || null : null,
  orderNote: orderNote.trim() || null,
  deliveryAddress:
    orderType === "DELIVERY"
      ? [
          deliveryAddress.trim(),
          customerPhone.trim() ? `Phone: ${customerPhone.trim()}` : null,
          deliveryLocation.trim() ? `Location: ${deliveryLocation.trim()}` : null,
        ]
          .filter(Boolean)
          .join("\n")
      : null,
  deliverySessionId: orderType === "DELIVERY" ? (deliverySession?.id ?? null) : null,
  deliverySessionCode: orderType === "DELIVERY" ? (deliverySession?.code ?? null) : null,
  deliveryFee: orderType === "DELIVERY" ? Math.max(0, deliveryFee) : 0,
  items: items.map((item) => ({
    menuItemId: item.menuItemId,
    quantity: item.quantity,
    addOnIds: item.addOnIds,
    modifierOptionIds: item.modifierOptionIds,
    customerNote: item.note?.trim() || undefined,
  })),
});

// Keyboard scanners terminate with Enter. Keep numeric codes as text, including leading zeroes.
export function findScannedItem(items: MenuItem[], query: string) {
  const code = query.trim().toUpperCase();
  if (!code) return null;
  const matches = items.filter((item) =>
    [item.sku, item.barcode].some((value) => value?.toUpperCase() === code),
  );
  if (matches.length !== 1) return null;
  const item = matches[0];
  return item &&
    item.isActive !== false &&
    item.isAvailable &&
    (!item.hasStockTracking || Number(item.stock) > 0)
    ? item
    : null;
}

export function needsItemOptions(item: MenuItem) {
  return Boolean(
    item.hasActiveAddOns || item.hasActiveModifiers || item.allowAddOns || item.allowModifiers,
  );
}

export function cartUnits(cart: CustomerCartItem[]) {
  const units = new Map<string, number>();
  for (const line of cart)
    units.set(line.menuItemId, (units.get(line.menuItemId) ?? 0) + line.quantity);
  return units;
}

export function remainingUnits(
  item: MenuItem,
  units: Map<string, number>,
  editing?: CustomerCartItem,
) {
  if (!item.hasStockTracking) return null;
  const reserved = units.get(item.id) ?? 0;
  const own = editing?.menuItemId === item.id ? editing.quantity : 0;
  return Math.max(0, Number(item.stock ?? 0) - reserved + own);
}

// Only merge an unmodified line. A cashier's note or choices belong to that line alone.
export function addPlainUnit(cart: CustomerCartItem[], next: CustomerCartItem) {
  const plain = cart.find(
    (line) =>
      line.menuItemId === next.menuItemId &&
      !line.note &&
      !line.addOnIds.length &&
      !line.modifierOptionIds.length,
  );
  return plain
    ? cart.map((line) => (line === plain ? { ...line, quantity: line.quantity + 1 } : line))
    : [...cart, next];
}
