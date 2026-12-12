import { prisma } from "../config/prisma";
import type {
  UpdateShopSettingsInput,
  UpdateShowcaseSettingsInput,
} from "../validators/settings.validator";

const SHOP_SETTINGS_ID = "shop";
const DEFAULT_SHOP_NAME = "Ahnyar House";

// Public responses contain only presentation preferences, never shop credentials.
export const getShowcaseSettings = async () => {
  const settings = await prisma.shopSettings.findUnique({
    where: { id: SHOP_SETTINGS_ID },
    select: { showPublicPrices: true },
  });
  return settings ?? { showPublicPrices: true };
};

export const updateShowcaseSettings = async (input: UpdateShowcaseSettingsInput) => {
  return prisma.shopSettings.upsert({
    where: { id: SHOP_SETTINGS_ID },
    update: { showPublicPrices: input.showPublicPrices },
    create: {
      id: SHOP_SETTINGS_ID,
      name: DEFAULT_SHOP_NAME,
      showPublicPrices: input.showPublicPrices,
    },
    select: { showPublicPrices: true },
  });
};

export const getShopSettings = async () => {
  return prisma.shopSettings.upsert({
    where: { id: SHOP_SETTINGS_ID },
    update: {},
    create: {
      id: SHOP_SETTINGS_ID,
      name: DEFAULT_SHOP_NAME,
      wifiSsid: null,
      wifiPassword: null,
    },
  });
};

export const updateShopSettings = async (input: UpdateShopSettingsInput) => {
  return prisma.shopSettings.upsert({
    where: { id: SHOP_SETTINGS_ID },
    update: {
      name: input.name,
      address: input.address || null,
      phone: input.phone || null,
      taxId: input.taxId || null,
      wifiSsid: input.wifiSsid || null,
      wifiPassword: input.wifiPassword || null,
      mapLink: input.mapLink || null,
      facebookLink: input.facebookLink || null,
    },
    create: {
      id: SHOP_SETTINGS_ID,
      name: input.name,
      address: input.address || null,
      phone: input.phone || null,
      taxId: input.taxId || null,
      wifiSsid: input.wifiSsid || null,
      wifiPassword: input.wifiPassword || null,
      mapLink: input.mapLink || null,
      facebookLink: input.facebookLink || null,
    },
  });
};
