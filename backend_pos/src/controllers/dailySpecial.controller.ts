import { NextFunction, Request, Response } from "express";
import { DayOfWeek } from "@prisma/client";
import { successResponse } from "../utils/response";
import * as dailySpecialService from "../services/dailySpecial.service";

export const listDailySpecials = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const specials = await dailySpecialService.listDailySpecials();
    successResponse(res, "Daily specials fetched", specials);
  } catch (error) {
    next(error as Error);
  }
};

export const getTodaySpecials = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const specials = await dailySpecialService.getTodaySpecials();
    successResponse(res, "Today's specials fetched", specials);
  } catch (error) {
    next(error as Error);
  }
};

export const getItemsByDay = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const dayOfWeek = req.params.dayOfWeek as DayOfWeek;
    const items = await dailySpecialService.getItemsByDay(dayOfWeek);
    successResponse(res, "Items for the day fetched", items);
  } catch (error) {
    next(error as Error);
  }
};

export const addItemToDay = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const dayOfWeek = req.params.dayOfWeek as DayOfWeek;
    const { menuItemId } = req.body;

    const special = await dailySpecialService.addItemToDay(dayOfWeek, menuItemId);
    successResponse(res, "Item added to daily special", special, 201);
  } catch (error) {
    next(error as Error);
  }
};

export const removeItemFromDay = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const dayOfWeek = req.params.dayOfWeek as DayOfWeek;
    const { menuItemId } = req.body;

    await dailySpecialService.removeItemFromDay(dayOfWeek, menuItemId);
    successResponse(res, "Item removed from daily special", {});
  } catch (error) {
    next(error as Error);
  }
};
