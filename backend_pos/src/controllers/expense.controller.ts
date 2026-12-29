import { Request, Response } from "express";
import * as expenseService from "../services/expense.service";

export const getExpenses = async (req: Request, res: Response): Promise<Response> => {
  const data = await expenseService.getExpenses({
    type: req.query.type,
    date: req.query.date,
  });
  return res.json({ success: true, data });
};

export const getExpensesByDate = async (req: Request, res: Response): Promise<Response> => {
  const date = String(req.params.date ?? "");
  const data = await expenseService.getExpensesByDate(date);
  return res.json({ success: true, data });
};

export const createExpense = async (req: Request, res: Response): Promise<Response> => {
  const data = await expenseService.createExpense(req.body ?? {});
  return res
    .status(201)
    .json({ success: true, data: { ...data, accountingDay: expenseService.expenseDay(data) } });
};

export const updateExpense = async (req: Request, res: Response): Promise<Response> => {
  const id = String(req.params.id ?? "");
  const data = await expenseService.updateExpense(id, req.body ?? {});
  return res.json({
    success: true,
    data: { ...data, accountingDay: expenseService.expenseDay(data) },
  });
};

export const correctInventoryExpense = async (req: Request, res: Response): Promise<Response> => {
  const id = String(req.params.id ?? "");
  const data = await expenseService.correctInventoryExpense(id, req.body ?? {});
  return res.json({
    success: true,
    data: { ...data, accountingDay: expenseService.expenseDay(data) },
  });
};

export const deleteExpense = async (req: Request, res: Response): Promise<Response> => {
  const id = String(req.params.id ?? "");
  const data = await expenseService.deleteExpense(id);
  return res.json({ success: true, data });
};
