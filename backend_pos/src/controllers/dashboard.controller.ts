import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as dashboardService from "../services/dashboard.service";

export const getSummary = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { from?: string; to?: string; timezone?: string } = {};
    if (typeof req.query.from === "string") params.from = req.query.from;
    if (typeof req.query.to === "string") params.to = req.query.to;
    if (typeof req.query.tz === "string") params.timezone = req.query.tz;
    const data = await dashboardService.getSummary(params);
    successResponse(res, "Dashboard summary", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getRecentOrders = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const limitParam = typeof req.query.limit === "string" ? req.query.limit : "10";
    const limit = Number(limitParam);
    const data = await dashboardService.getRecentOrders(limit);
    successResponse(res, "Recent orders", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getStatistics = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { from?: string; to?: string; timezone?: string; groupBy?: string } = {};
    if (typeof req.query.from === "string") params.from = req.query.from;
    if (typeof req.query.to === "string") params.to = req.query.to;
    if (typeof req.query.tz === "string") params.timezone = req.query.tz;
    if (typeof req.query.groupBy === "string") params.groupBy = req.query.groupBy;
    const data = await dashboardService.getStatistics(params);
    successResponse(res, "Dashboard statistics", data);
  } catch (error) {
    next(error as Error);
  }
};
