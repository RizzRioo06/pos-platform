import { getShopSetup } from "../services/shopSetup.service";
import { env } from "../config/env";
import { ORDERING_PRESETS, WORKFLOW_SUGGESTIONS } from "../config/shopDefaults";
import {
  getAdminOrderingSettings,
  getDeliveryQuote,
  getOrderingSettings,
  saveOrderingSettings,
} from "../services/orderingDefaults.service";
import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import {
  deliverySessionQuery,
  orderingSchema,
  updateShopSettingsSchema,
  updateShowcaseSettingsSchema,
} from "../validators/settings.validator";
import * as settingsService from "../services/settings.service";

export const handleGetShowcaseSettings = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const settings = await settingsService.getShowcaseSettings();
    res.setHeader("Cache-Control", "no-store");
    successResponse(res, "Showcase settings fetched", settings);
  } catch (error) {
    next(error as Error);
  }
};

export const handleUpdateShowcaseSettings = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const input = updateShowcaseSettingsSchema.parse(req.body);
    const settings = await settingsService.updateShowcaseSettings(input);
    res.setHeader("Cache-Control", "no-store");
    successResponse(res, "Showcase settings updated", settings);
  } catch (error) {
    next(error as Error);
  }
};

export const handleGetShopSettings = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const settings = await settingsService.getShopSettings();
    res.setHeader("Cache-Control", "no-store");
    successResponse(res, "Shop settings fetched", settings);
  } catch (error) {
    next(error as Error);
  }
};

export const handleUpdateShopSettings = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const input = updateShopSettingsSchema.parse(req.body);
    const settings = await settingsService.updateShopSettings(input);
    res.setHeader("Cache-Control", "no-store");
    successResponse(res, "Shop settings updated", settings);
  } catch (error) {
    next(error as Error);
  }
};

export const handleGetAdminShopSettings = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    res.setHeader("Cache-Control", "no-store");
    successResponse(res, "Shop settings fetched", await settingsService.getAdminShopSettings());
  } catch (error) {
    next(error as Error);
  }
};

export const handleGetReceiptProfile = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    res.setHeader("Cache-Control", "no-store");
    successResponse(res, "Receipt profile fetched", await settingsService.getReceiptProfile());
  } catch (error) {
    next(error as Error);
  }
};

export async function handleGetOrderingSettings(req: Request, res: Response) {
  const configuration =
    req.user?.role === "ADMIN"
      ? await getAdminOrderingSettings()
      : { settings: await getOrderingSettings() };
  res.set("Cache-Control", "no-store");
  successResponse(res, "Ordering settings fetched", {
    ...configuration,
    presets: ORDERING_PRESETS,
    suggestions: WORKFLOW_SUGGESTIONS,
    timeZone: env.SHOP_TIME_ZONE,
  });
}

export async function handleUpdateOrderingSettings(req: Request, res: Response) {
  const settings = await saveOrderingSettings(orderingSchema.parse(req.body), req.user!.id);
  res.set("Cache-Control", "no-store");
  successResponse(res, "Ordering settings saved", settings);
}

export async function handleGetDeliveryQuote(req: Request, res: Response) {
  const sessionId = deliverySessionQuery.parse(req.query.sessionId);
  res.set("Cache-Control", "no-store");
  successResponse(res, "Delivery fee fetched", await getDeliveryQuote(sessionId));
}

export const handleGetShopSetup = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    successResponse(res, "Shop setup checked", await getShopSetup());
  } catch (error) {
    next(error);
  }
};
