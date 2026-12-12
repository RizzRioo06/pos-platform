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
  (orderType !== "DINE_IN" && item.boxFeeEnabled ? Number(item.boxFeeAmount ?? 5) : 0);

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
