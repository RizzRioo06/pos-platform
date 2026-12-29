import type { Prisma } from "@prisma/client";

type Event =
  | {
      entityType: "CatalogBulk";
      action:
        | "BARCODES_GENERATED"
        | "CATEGORY_CHANGED"
        | "PRICE_CHANGED"
        | "AVAILABILITY_CHANGED"
        | "KITCHEN_ROUTING_CHANGED"
        | "TRACKING_ENABLED"
        | "TRACKING_DISABLED"
        | "ARCHIVED"
        | "RESTORED"
        | "PHOTOS_REMOVED"
        | "PHOTOS_UPDATED";
      details: { ids: string[] };
    }
  | {
      entityType: "Catalog";
      action: "IMPORTED";
      details: { items: number; tracked: number; categories: number };
    }
  | {
      entityType: "Loyalty";
      action:
        | "PROGRAM_UPDATED"
        | "ENROLLED"
        | "PAUSED"
        | "RESUMED"
        | "REDEEMED"
        | "REDEMPTION_REVERSED";
    }
  | { entityType: "Customer"; action: "CREATED" | "UPDATED" | "ARCHIVED" | "RESTORED" }
  | {
      entityType: "Customer";
      action: "ORDER_LINKED" | "ORDER_UNLINKED";
      details: { orderId: string };
    }
  | { entityType: "SalesPromotion"; action: "CREATED" | "DISABLED" }
  | {
      entityType: "Order";
      action: "DISCOUNT_APPLIED" | "DISCOUNT_REMOVED";
      details: {
        reason: string;
        kind: string;
        value: number;
        promotionId: string | null;
        from: string;
        to: string;
        adjustments: { id: string; from: string; to: string }[];
      };
    }
  | {
      entityType: "CashShift";
      action: "OPENED" | "CASH_IN" | "CASH_OUT" | "CASH_REFUND" | "CLOSED";
      details: { amount: string; revision: number; expected?: string };
    }
  | { entityType: "User"; action: "WAITER_CREATED" | "PROFILE_UPDATED" | "PASSWORD_CHANGED" }
  | { entityType: "PurchaseOrder"; action: "CREATED" | "CLOSED" }
  | {
      entityType: "Supplier";
      action: "CREATED" | "UPDATED";
      details: { version: number; isActive: boolean };
    }
  | {
      entityType: "MenuItem";
      action: "STOCK_RECEIVED";
      details: {
        receiptId: string;
        before: number;
        after: number;
        quantity: number;
        reference: string;
        sku: string | null;
      };
    }
  | {
      entityType: "MenuItem";
      action: "STOCK_ADJUSTED" | "RESTOCKED";
      details: { before: number | null; after: number | null };
    }
  | {
      entityType: "OrderItem";
      action: "RETURNED" | "EXCHANGED";
      details: {
        returnId: string;
        quantity: number;
        refund: string;
        restocked: boolean;
        replacementSku: string | null;
      };
    }
  | {
      entityType: "ShopSettings";
      action: "ORDERING_UPDATED";
      details: { version: number; fields: string[] };
    }
  | {
      entityType: "Payment";
      action: "CONFIRMED" | "SHARE_COLLECTED" | "SHARE_RETURNED" | "SHARE_REFUNDED";
      details: { orderIds: string[]; method: string; total: string };
    }
  | {
      entityType: "Payment";
      action: "REFUND_REQUESTED";
      details: { orderIds: string[]; total: string; method: string };
    }
  | { entityType: "Table"; action: "DELETED" }
  | { entityType: "Order"; action: "CREATED" | "CANCELLED" }
  | { entityType: "Order"; action: "STATUS_CHANGED"; details: { from: string; to: string } }
  | {
      entityType: "Order";
      action: "ITEM_ADDED" | "ITEMS_CANCELLED";
      details: { itemIds: string[] };
    }
  | { entityType: "Order"; action: "DELIVERY_FEE_CHANGED"; details: { from: string; to: string } };

// Only allow explicit operational fields. Never copy notes, credentials or customer data.
export async function recordAuditEvent(
  tx: Prisma.TransactionClient,
  actorId: string | undefined,
  entityId: string,
  event: Event,
) {
  await tx.auditEvent.create({
    data: {
      entityId,
      actorId: actorId ?? null,
      entityType: event.entityType,
      action: event.action,
      details: "details" in event ? event.details : {},
    },
  });
}
