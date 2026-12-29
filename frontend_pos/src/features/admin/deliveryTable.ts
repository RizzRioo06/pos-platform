import type { RestaurantTable } from "../../types/domain";

// Old clients may still omit the purpose. Preserve their QR links.
export const isDeliveryTable = (table?: RestaurantTable | null) =>
  table?.deliveryLink ?? table?.name.trim().toLowerCase() === "delivery";
