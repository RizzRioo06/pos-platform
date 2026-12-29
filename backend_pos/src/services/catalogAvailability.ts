import type { DayOfWeek, Prisma } from "@prisma/client";
import { shopWeekday } from "../utils/shopCalendar";

// Visibility is separate from stock and availability. Sold-out items can still be displayed.
// Historical sales and administrative planning must not be filtered by today's catalog.
export function visibleCatalogItems(dayOfWeek: DayOfWeek = shopWeekday()) {
  return {
    isActive: true,
    category: { isActive: true },
    OR: [{ category: { scheduledOnly: false } }, { dailySpecials: { some: { dayOfWeek } } }],
  } satisfies Prisma.MenuItemWhereInput;
}

export const scheduledCatalogItem = {
  isActive: true,
  category: { isActive: true, scheduledOnly: true },
} satisfies Prisma.MenuItemWhereInput;

// A linked daily choice inherits the linked item's schedule and availability.
// Ordinary options remain independent of merchandise and preparation settings.
export function visibleModifierOptions(dayOfWeek: DayOfWeek = shopWeekday()) {
  return {
    isActive: true,
    OR: [
      { linkedMenuItemId: null },
      { linkedMenuItem: { ...visibleCatalogItems(dayOfWeek), isAvailable: true } },
    ],
  } satisfies Prisma.ModifierOptionWhereInput;
}

export function withVisibleDefault<
  T extends {
    defaultModifierOptionId: string | null;
    modifierGroup: { options: { id: string }[] };
  },
>(assignment: T) {
  const id = assignment.defaultModifierOptionId;
  if (!id || assignment.modifierGroup.options.some((option) => option.id === id)) return assignment;
  return { ...assignment, defaultModifierOptionId: null, defaultModifierOption: null };
}
