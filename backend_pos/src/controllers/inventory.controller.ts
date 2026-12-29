import { Request, Response } from "express";
import * as inventoryService from "../services/inventory.service";

export const getInventory = async (req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.getInventory(req.query.includeArchived === "true");
  return res.json({ success: true, data });
};

export const restoreIngredient = async (req: Request, res: Response): Promise<Response> => {
  const id = String(req.params.id ?? "");
  const data = await inventoryService.restoreIngredient(id);
  return res.json({ success: true, data });
};

export const getIngredientById = async (req: Request, res: Response): Promise<Response> => {
  const id = String(req.params.id ?? "");
  const data = await inventoryService.getIngredientById(id);
  return res.json({ success: true, data });
};

export const createIngredient = async (req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.createIngredient(req.body ?? {});
  return res.status(201).json({ success: true, data });
};

export const updateIngredient = async (req: Request, res: Response): Promise<Response> => {
  const id = String(req.params.id ?? "");
  const data = await inventoryService.updateIngredient(id, req.body ?? {});
  return res.json({ success: true, data });
};

export const deleteIngredient = async (req: Request, res: Response): Promise<Response> => {
  const id = String(req.params.id ?? "");
  const data = await inventoryService.deleteIngredient(id);
  return res.json({ success: true, data });
};

export const restockIngredient = async (req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.restockIngredient(req.body ?? {});
  return res.json({ success: true, data });
};

export const useIngredient = async (req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.useIngredient(req.body ?? {});
  return res.json({ success: true, data });
};

export const wasteIngredient = async (req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.wasteIngredient(req.body ?? {});
  return res.json({ success: true, data });
};

export const getLowStock = async (_req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.getLowStock();
  return res.json({ success: true, data });
};

export const getTransactions = async (_req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.getTransactions();
  return res.json({ success: true, data });
};

export const getIngredientTransactions = async (req: Request, res: Response): Promise<Response> => {
  const id = String(req.params.id ?? "");
  const data = await inventoryService.getIngredientTransactions(id);
  return res.json({ success: true, data });
};

export const getBatches = async (req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.getBatches({
    ingredientId: req.query.ingredientId,
  });
  return res.json({ success: true, data });
};

export const getBatchUsages = async (req: Request, res: Response): Promise<Response> => {
  const data = await inventoryService.getBatchUsages({
    ingredientId: req.query.ingredientId,
  });
  return res.json({ success: true, data });
};
