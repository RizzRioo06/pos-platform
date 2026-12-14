import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as dailyMenuService from "../services/dailyMenu.service";

export const createDailyItem = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { nameEn, nameMy, nameTh, categoryId, mainPrice, addOnPrice, modifierGroupId } = req.body;

    const result = await dailyMenuService.createDailyMenuItem({
      nameEn,
      nameMy,
      nameTh,
      categoryId,
      mainPrice,
      addOnPrice,
      modifierGroupId,
    });

    successResponse(res, "Daily menu item created successfully", result, 201);
  } catch (error) {
    next(error as Error);
  }
};
