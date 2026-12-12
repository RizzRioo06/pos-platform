import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as menuService from "../services/menu.service";

export const listMenu = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const items = await menuService.listMenuPublic();
    successResponse(res, "Menu fetched", items);
  } catch (error) {
    next(error as Error);
  }
};

export const listMenuAdmin = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const items = await menuService.listMenuAdmin();
    successResponse(res, "Menu fetched", items);
  } catch (error) {
    next(error as Error);
  }
};

export const getMenuById = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const item = await menuService.getMenuPublicById(req.params.id as string);
    successResponse(res, "Menu item fetched", item);
  } catch (error) {
    next(error as Error);
  }
};

export const listMenuByCategory = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const items = await menuService.listMenuByCategoryPublic(req.params.categoryId as string);
    successResponse(res, "Menu fetched", items);
  } catch (error) {
    next(error as Error);
  }
};

export const createMenu = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const imageUrl = req.file ? `/uploads/menu/admin/${req.file.filename}` : req.body.imageUrl;
    const item = await menuService.createMenuItem({
      ...req.body,
      imageUrl,
    });
    successResponse(res, "Menu item created", item, 201);
  } catch (error) {
    next(error as Error);
  }
};

export const updateMenu = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const imageUrl = req.file ? `/uploads/menu/admin/${req.file.filename}` : req.body.imageUrl;
    const item = await menuService.updateMenuItem(req.params.id as string, {
      ...req.body,
      imageUrl,
    });
    successResponse(res, "Menu item updated", item);
  } catch (error) {
    next(error as Error);
  }
};

export const deleteMenu = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const item = await menuService.deleteMenuItem(req.params.id as string);
    successResponse(res, "Menu item deleted", item);
  } catch (error) {
    next(error as Error);
  }
};

export const updateAvailability = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const item = await menuService.setMenuAvailability(
      req.params.id as string,
      req.body.isAvailable,
    );
    successResponse(res, "Availability updated", item);
  } catch (error) {
    next(error as Error);
  }
};

export const updateMenuStock = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const item = await menuService.updateMenuItemStock(req.params.id as string, req.body.stock);
    successResponse(res, "Stock updated", item);
  } catch (error) {
    next(error as Error);
  }
};

export const restockMenu = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const item = await menuService.restockMenuItem(req.params.id as string);
    successResponse(res, "Menu item restocked to initial stock", item);
  } catch (error) {
    next(error as Error);
  }
};

export const getMenuDetails = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const details = await menuService.getMenuItemDetails(req.params.id as string);
    successResponse(res, "Menu item details fetched", details);
  } catch (error) {
    next(error as Error);
  }
};
