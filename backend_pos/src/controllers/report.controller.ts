import { getReportInsights } from "../services/reportInsights.service";
import type { Request, RequestHandler } from "express";
import { successResponse } from "../utils/response";
import * as reportService from "../services/report.service";

type Range = { start?: string; end?: string };

function rangeQuery({ query }: Request): Range {
  return {
    ...(typeof query.start === "string" ? { start: query.start } : {}),
    ...(typeof query.end === "string" ? { end: query.end } : {}),
  };
}

function periodReport(message: string, load: (range: Range) => Promise<unknown>): RequestHandler {
  return async (req, res) => {
    successResponse(res, message, await load(rangeQuery(req)));
  };
}

function dailyReport(
  message: string,
  load: (params: { date?: string }) => Promise<unknown>,
): RequestHandler {
  return async (req, res) => {
    const { date } = req.query;
    successResponse(res, message, await load(typeof date === "string" ? { date } : {}));
  };
}

export const getSalesTrend: RequestHandler = async (req, res) => {
  const { item, itemId } = req.query;
  const data = await reportService.getSalesTrend({
    ...rangeQuery(req),
    ...(typeof item === "string" ? { item } : {}),
    ...(typeof itemId === "string" ? { itemId } : {}),
  });
  successResponse(res, "Sales trend", data);
};

export const getInsights: RequestHandler = async (req, res) => {
  const period = req.query.period;
  const data = await getReportInsights({
    ...rangeQuery(req),
    ...(typeof period === "string" ? { period } : {}),
  });
  res.set("Cache-Control", "private, no-store");
  successResponse(res, "Report insights", data);
};
export const getSummary = periodReport("Report summary", reportService.getSummary);
export const getExpensesDetail = periodReport("Expenses detail", reportService.getExpensesDetail);
export const getDailySalesBreakdown = periodReport(
  "Daily sales breakdown",
  reportService.getDailySalesBreakdown,
);
export const getStaffConsumption = periodReport(
  "Staff consumption",
  reportService.getStaffConsumption,
);
export const getTopItems = periodReport("Top items", reportService.getTopItems);
export const getIngredientUsageSummary = periodReport(
  "Ingredient usage",
  reportService.getIngredientUsageSummary,
);
export const getHourlySales = dailyReport("Hourly sales", reportService.getHourlySales);
export const getDailyUsage = dailyReport("Daily usage", reportService.getDailyUsage);
