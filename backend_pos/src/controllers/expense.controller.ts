import { Request, Response } from "express";
import { ApiError } from "../utils/errors";
import * as expenseService from "../services/expense.service";

const handleError = (res: Response, error: unknown, fallbackMessage: string): Response => {
  // eslint-disable-next-line no-console
  console.error(error);
  if (error instanceof ApiError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  return res.status(500).json({
    success: false,
    message: fallbackMessage,
  });
};

export const getExpenses = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await expenseService.getExpenses({
      type: req.query.type,
      date: req.query.date,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch expenses");
  }
};

export const getExpensesByDate = async (req: Request, res: Response): Promise<Response> => {
  try {
    const date = String(req.params.date ?? "");
    const data = await expenseService.getExpensesByDate(date);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch expenses by date");
  }
};

export const createExpense = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await expenseService.createExpense(req.body);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to create expense");
  }
};

export const updateExpense = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = String(req.params.id ?? "");
    const data = await expenseService.updateExpense(id, req.body);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to update expense");
  }
};

export const correctInventoryExpense = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = String(req.params.id ?? "");
    const data = await expenseService.correctInventoryExpense(id, req.body);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to correct inventory expense");
  }
};

export const deleteExpense = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = String(req.params.id ?? "");
    const data = await expenseService.deleteExpense(id);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to delete expense");
  }
};
