import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as reportService from "../services/report.service";

export const getSummary = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { start?: string; end?: string } = {};
    if (typeof req.query.start === "string") params.start = req.query.start;
    if (typeof req.query.end === "string") params.end = req.query.end;
    const data = await reportService.getSummary(params);
    successResponse(res, "Report summary", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getSalesTrend = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { start?: string; end?: string; item?: string; itemId?: string } = {};
    if (typeof req.query.start === "string") params.start = req.query.start;
    if (typeof req.query.end === "string") params.end = req.query.end;
    if (typeof req.query.item === "string") params.item = req.query.item;
    if (typeof req.query.itemId === "string") params.itemId = req.query.itemId;
    const data = await reportService.getSalesTrend(params);
    successResponse(res, "Sales trend", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getHourlySales = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { date?: string } = {};
    if (typeof req.query.date === "string") params.date = req.query.date;
    const data = await reportService.getHourlySales(params);
    successResponse(res, "Hourly sales", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getExpensesDetail = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { start?: string; end?: string } = {};
    if (typeof req.query.start === "string") params.start = req.query.start;
    if (typeof req.query.end === "string") params.end = req.query.end;
    const data = await reportService.getExpensesDetail(params);
    successResponse(res, "Expenses detail", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getDailySalesBreakdown = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { start?: string; end?: string } = {};
    if (typeof req.query.start === "string") params.start = req.query.start;
    if (typeof req.query.end === "string") params.end = req.query.end;
    const data = await reportService.getDailySalesBreakdown(params);
    successResponse(res, "Daily sales breakdown", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getDailyUsage = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { date?: string } = {};
    if (typeof req.query.date === "string") params.date = req.query.date;
    const data = await reportService.getDailyUsage(params);
    successResponse(res, "Daily usage", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getStaffConsumption = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const params: { start?: string; end?: string } = {};
    if (typeof req.query.start === "string") params.start = req.query.start;
    if (typeof req.query.end === "string") params.end = req.query.end;
    const data = await reportService.getStaffConsumption(params);
    successResponse(res, "Staff consumption", data);
  } catch (error) {
    next(error as Error);
  }
};

export const getTopItems = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const paramsTop: { start?: string; end?: string } = {};
    if (typeof req.query.start === "string") paramsTop.start = req.query.start;
    if (typeof req.query.end === "string") paramsTop.end = req.query.end;
    const data = await reportService.getTopItems(paramsTop);
    successResponse(res, "Top items", data);
  } catch (error) {
    next(error as Error);
  }
};
