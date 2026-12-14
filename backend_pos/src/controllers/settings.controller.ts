import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import {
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
