import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as dishAdjustmentService from "../services/dishAdjustment.service";

export const getDishAdjustments = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { start?: string; end?: string } = {};
    if (typeof req.query.start === "string") params.start = req.query.start;
    if (typeof req.query.end === "string") params.end = req.query.end;
    const data = await dishAdjustmentService.getDishAdjustments(params);
    successResponse(res, "Dish adjustments", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getTodayDishAdjustments = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const data = await dishAdjustmentService.getTodayDishAdjustments();
    successResponse(res, "Today dish adjustments", data);
  } catch (error) {
    next(error as Error);
  }
};

export const createDishAdjustment = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const data = await dishAdjustmentService.createDishAdjustment(req.body, req.user?.id);
    successResponse(res, "Dish adjustment created", data, 201);
  } catch (error) {
    next(error as Error);
  }
};

export const deleteDishAdjustment = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const data = await dishAdjustmentService.deleteDishAdjustment(
      String(req.params.id ?? ""),
      req.user?.id,
    );
    successResponse(res, "Dish adjustment deleted", data);
  } catch (error) {
    next(error as Error);
  }
};
