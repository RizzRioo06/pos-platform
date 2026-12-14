import { getCustomerMenu, type CustomerMenuResponse } from "../../api/customerMenuApi";
import type {
  AddOn,
  MenuItem,
  MenuItemAddOnAssignment,
  MenuItemModifierAssignment,
} from "../../types/domain";

const MENU_STALE_MS = 5 * 60 * 1000;

let cachedMenu: CustomerMenuResponse | null = null;
let cachedAt = 0;
let inflightRequest: Promise<CustomerMenuResponse> | null = null;

export const getCachedCustomerMenuSnapshot = () => cachedMenu;

export const invalidateCustomerMenuCache = () => {
  cachedMenu = null;
  cachedAt = 0;
  inflightRequest = null;
};

export const loadCustomerMenu = async (options: { force?: boolean } = {}) => {
  const now = Date.now();
  if (!options.force && cachedMenu && now - cachedAt < MENU_STALE_MS) {
    return cachedMenu;
  }

  if (!options.force && inflightRequest) {
    return inflightRequest;
  }

  inflightRequest = getCustomerMenu()
    .then((menu) => {
      cachedMenu = menu;
      cachedAt = Date.now();
      return menu;
    })
    .finally(() => {
      inflightRequest = null;
    });

  return inflightRequest;
};

export const getCustomerMenuItemFromCache = (id: string): MenuItem | null =>
  cachedMenu?.items.find((item) => item.id === id) ?? null;

export const getCustomerMenuItemAddOnsFromCache = (
  id: string,
): MenuItemAddOnAssignment[] | null => {
  const item = getCustomerMenuItemFromCache(id) as
    | (MenuItem & { addOns?: MenuItemAddOnAssignment[] })
    | null;
  return item?.addOns ?? null;
};

export const getCustomerMenuItemModifiersFromCache = (
  id: string,
): MenuItemModifierAssignment[] | null => {
  const item = getCustomerMenuItemFromCache(id) as
    | (MenuItem & { modifierGroups?: MenuItemModifierAssignment[] })
    | null;
  return item?.modifierGroups ?? null;
};

export const getActiveAddOnsFromMenuItem = (id: string): AddOn[] | null => {
  const assignments = getCustomerMenuItemAddOnsFromCache(id);
  if (!assignments) return null;
  return assignments.map((assignment) => assignment.addOn).filter((addOn) => addOn.isActive !== false);
};
