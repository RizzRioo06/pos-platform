import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as addonService from "../services/addon.service";

export const listAddOns = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const addons = await addonService.listAddOns();
    successResponse(res, "Add-ons fetched", addons);
  } catch (error) {
    next(error as Error);
  }
};

export const getAddOnById = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const addon = await addonService.getAddOnById(req.params.id as string);
    successResponse(res, "Add-on fetched", addon);
  } catch (error) {
    next(error as Error);
  }
};

export const createAddOn = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const addon = await addonService.createAddOn(req.body);
    successResponse(res, "Add-on created", addon, 201);
  } catch (error) {
    next(error as Error);
  }
};

export const updateAddOn = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const addon = await addonService.updateAddOn(req.params.id as string, req.body);
    successResponse(res, "Add-on updated", addon);
  } catch (error) {
    next(error as Error);
  }
};

export const deleteAddOn = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const addon = await addonService.deleteAddOn(req.params.id as string);
    successResponse(res, "Add-on deleted", addon);
  } catch (error) {
    next(error as Error);
  }
};

export const getMenuItemAddOns = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const addons = await addonService.getMenuItemAddOns(req.params.menuId as string);
    successResponse(res, "Menu item add-ons fetched", addons);
  } catch (error) {
    next(error as Error);
  }
};

export const assignAddOnsToMenuItem = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await addonService.assignAddOnsToMenuItem(
      req.params.menuId as string,
      req.body.addOnIds,
    );
    successResponse(res, "Add-ons assigned to menu item", result);
  } catch (error) {
    next(error as Error);
  }
};
