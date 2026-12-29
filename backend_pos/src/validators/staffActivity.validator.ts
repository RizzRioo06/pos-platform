import { z } from "zod";

export const activityAreas = {
  Loyalty: "Loyalty",
  CatalogBulk: "Bulk catalog changes",
  Catalog: "Catalog imports",
  Customer: "Customers",
  User: "Staff accounts",
  Order: "Orders",
  SalesPromotion: "Promotions",
  Payment: "Payments",
  CashShift: "Cash shifts",
  OrderItem: "Returns & exchanges",
  MenuItem: "Product stock",
  Supplier: "Suppliers",
  PurchaseOrder: "Purchase orders",
  Table: "Tables",
  ShopSettings: "Shop settings",
} as const;

const day = z.iso.date().refine((value) => !value.startsWith("0000-"));
export const staffActivityQuery = z
  .strictObject({
    actorId: z.union([z.string().uuid(), z.literal("unattributed")]).optional(),
    area: z
      .enum(
        Object.keys(activityAreas) as [
          keyof typeof activityAreas,
          ...(keyof typeof activityAreas)[],
        ],
      )
      .optional(),
    start: day.optional(),
    end: day.optional(),
    cursor: z.string().uuid().optional(),
  })
  .refine((query) => !query.start || !query.end || query.start <= query.end, {
    message: "Choose an end date on or after the start date.",
  });

export type StaffActivityQuery = z.infer<typeof staffActivityQuery>;
