import type { MenuItem } from "../../types/domain";

// Synthetic featured item identifiers for the sanitized import.
// Dedicated demo fixtures will configure the actual featured selection.
export const MFU_FEATURED_DISH_IDS = [
  "dce817cb-f79a-5304-96dd-24f69477f357",
  "21f8c106-91a7-56a9-9a24-30af1160d6ba",
  "60da8931-a7f9-5ced-81a9-b8473ba92efb",
  "86bc7767-51b8-53bf-b7e3-3489e76869f0",
  "0c4542ed-8ee5-5fc4-940d-4b28c5301833",
  "a692948a-0c81-57e2-9a1c-201750a2f119",
  "058a79b5-d96e-56c3-8d26-b51cc4f765f9",
  "d9a06e34-ddd0-5696-bff7-4310c5c4fb98",
  "65419700-518b-538b-9473-a54b9c305556",
  "84bee6f3-c17c-536a-9d2f-63c9021dd7d4",
] as const;

export const getFeaturedDishes = (items: MenuItem[]) => {
  const byId = new Map(items.map((item) => [item.id, item]));
  return MFU_FEATURED_DISH_IDS.flatMap((id) => {
    const item = byId.get(id);
    return item && item.isActive !== false ? [item] : [];
  });
};
