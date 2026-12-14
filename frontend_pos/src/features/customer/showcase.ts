import type { MenuItem } from "../../types/domain";

// Use the deployment's current catalogue, preserving its order. No fixture IDs in product code.
export const getFeaturedDishes = (items: MenuItem[]) =>
  items.filter((item) => item.isActive !== false && item.category?.isActive !== false).slice(0, 10);
