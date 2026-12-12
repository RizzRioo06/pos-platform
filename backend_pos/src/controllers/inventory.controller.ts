import { Request, Response } from "express";
import { ApiError } from "../utils/errors";
import * as inventoryService from "../services/inventory.service";

const handleError = (res: Response, error: unknown, fallbackMessage: string): Response => {
  // Log to surface the root cause during development.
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

export const getInventory = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.getInventory(req.query.includeArchived === "true");
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch inventory");
  }
};

export const restoreIngredient = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = String(req.params.id ?? "");
    const data = await inventoryService.restoreIngredient(id);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to restore ingredient");
  }
};

export const getIngredientById = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = String(req.params.id ?? "");
    const data = await inventoryService.getIngredientById(id);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch ingredient");
  }
};

export const createIngredient = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.createIngredient(req.body);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to create ingredient");
  }
};

export const updateIngredient = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = String(req.params.id ?? "");
    const data = await inventoryService.updateIngredient(id, req.body);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to update ingredient");
  }
};

export const deleteIngredient = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = String(req.params.id ?? "");
    const data = await inventoryService.deleteIngredient(id);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to delete ingredient");
  }
};

export const restockIngredient = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.restockIngredient(req.body);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to restock inventory");
  }
};

export const useIngredient = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.useIngredient(req.body);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to record usage");
  }
};

export const wasteIngredient = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.wasteIngredient(req.body);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to record waste");
  }
};

export const getLowStock = async (_req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.getLowStock();
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch low stock");
  }
};

export const getTransactions = async (_req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.getTransactions();
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch transactions");
  }
};

export const getIngredientTransactions = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = String(req.params.id ?? "");
    const data = await inventoryService.getIngredientTransactions(id);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch ingredient transactions");
  }
};

export const getBatches = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.getBatches({
      ingredientId: req.query.ingredientId,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch inventory batches");
  }
};

export const getBatchUsages = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await inventoryService.getBatchUsages({
      ingredientId: req.query.ingredientId,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch inventory batch usage");
  }
};
