import { visibleModifierOptions } from "./catalogAvailability";
import type { DayOfWeek, MenuItem, MenuItemModifierGroup, Prisma } from "@prisma/client";
import type { OrderItemInput } from "../validators/order.validator";
import { ApiError } from "../utils/errors";

type Selection = Pick<OrderItemInput, "menuItemId" | "addOnIds" | "modifierOptionIds">;
type Product = Pick<MenuItem, "id" | "allowAddOns" | "allowModifiers"> & {
  modifierGroups: MenuItemModifierGroup[];
};

const uniqueIds = (ids: string[]) => [...new Set(ids.map((id) => id.toLowerCase()))];

// Preserve the database result order for legacy validated-payload retries.
// Index once, then visit only the choices requested by this line.
function indexChoices<T extends { id: string }>(rows: T[]) {
  const byId = new Map(rows.map((row, position) => [row.id, { row, position }]));
  return (ids: string[], missing: string) =>
    uniqueIds(ids)
      .map((id) => {
        const entry = byId.get(id);
        if (!entry) throw new ApiError(400, missing);
        return entry;
      })
      .sort((a, b) => a.position - b.position)
      .map(({ row }) => row);
}

// Keep this snapshot local to one cart or one addition transaction. Two lines
// for the same product can require different selections and prices.
export async function loadOrderOptions(db: Prisma.TransactionClient, items: Selection[]) {
  const addOnIds = uniqueIds(items.flatMap((item) => item.addOnIds ?? []));
  const modifierIds = uniqueIds(items.flatMap((item) => item.modifierOptionIds ?? []));
  const productsWithExtras = uniqueIds(
    items.filter((item) => item.addOnIds?.length).map((item) => item.menuItemId),
  );
  const [extras, assignments, options] = await Promise.all([
    addOnIds.length ? db.addOn.findMany({ where: { id: { in: addOnIds } } }) : [],
    addOnIds.length
      ? db.menuItemAddOn.findMany({
          where: { menuItemId: { in: productsWithExtras }, addOnId: { in: addOnIds } },
        })
      : [],
    modifierIds.length
      ? db.modifierOption.findMany({
          where: { id: { in: modifierIds } },
          include: { modifierGroup: true },
        })
      : [],
  ]);
  const allowedExtras = new Set(assignments.map((a) => a.menuItemId + ":" + a.addOnId));
  const findExtras = indexChoices(extras);
  const findOptions = indexChoices(options);

  return (product: Product, selection: Selection) => {
    const extraIds = selection.addOnIds ?? [];
    if (extraIds.length && !product.allowAddOns)
      throw new ApiError(400, "This menu item does not allow add-ons");
    const addOns = findExtras(extraIds, "Add-on not found");
    if (addOns.length !== extraIds.length) throw new ApiError(400, "Add-on not found");
    if (addOns.some((extra) => !extra.isActive)) throw new ApiError(400, "Add-on is inactive");
    if (addOns.some((extra) => !allowedExtras.has(product.id + ":" + extra.id)))
      throw new ApiError(400, "Add-on is not assigned to this menu item");

    const ids = selection.modifierOptionIds ?? [];
    if (ids.length !== uniqueIds(ids).length)
      throw new ApiError(400, "Duplicate modifier option is not allowed");
    if (!ids.length && product.modifierGroups.some((group) => group.minSelection > 0))
      throw new ApiError(400, "Required modifier group is missing");
    if (ids.length && !product.allowModifiers)
      throw new ApiError(400, "This menu item does not allow modifiers");

    const modifierOptions = findOptions(ids, "Modifier option not found");
    if (modifierOptions.some((option) => !option.isActive))
      throw new ApiError(400, "Modifier option is inactive");
    const counts = new Map(product.modifierGroups.map((group) => [group.modifierGroupId, 0]));
    for (const option of modifierOptions) {
      const count = counts.get(option.modifierGroupId);
      if (count === undefined || !option.modifierGroup.isActive)
        throw new ApiError(400, "Modifier option is not assigned to this menu item");
      counts.set(option.modifierGroupId, count + 1);
    }
    for (const group of product.modifierGroups) {
      const count = counts.get(group.modifierGroupId) ?? 0;
      if (count < group.minSelection || count > group.maxSelection)
        throw new ApiError(400, "Modifier selection count is invalid");
    }
    return { addOns, modifierOptions };
  };
}

export type ValidatedOptions = ReturnType<Awaited<ReturnType<typeof loadOrderOptions>>>;

// Check after the shop lock so a category or schedule edit cannot slip between
// cart validation and sale. One lookup for all linked choices, none for ordinary carts.
export async function assertLinkedOptionsAvailable(
  tx: Prisma.TransactionClient,
  selections: ValidatedOptions[],
  day: DayOfWeek,
) {
  const ids = new Set<string>();
  for (const selection of selections)
    for (const option of selection.modifierOptions) if (option.linkedMenuItemId) ids.add(option.id);
  if (!ids.size) return;
  const count = await tx.modifierOption.count({
    where: { id: { in: [...ids] }, ...visibleModifierOptions(day) },
  });
  if (count !== ids.size)
    throw new ApiError(409, "Modifier option is no longer available. Reload the item.");
}
