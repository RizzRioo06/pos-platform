import { Request, Response } from "express";
import { ApiError } from "../utils/errors";
import * as recipeService from "../services/recipe.service";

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

export const createRecipe = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await recipeService.createRecipe(req.body);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to create recipe");
  }
};

export const getRecipeByMenuId = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await recipeService.getRecipeByMenuId(String(req.params.menuId ?? ""));
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch recipe");
  }
};

export const updateRecipe = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await recipeService.updateRecipe(String(req.params.menuId ?? ""), req.body);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to update recipe");
  }
};

export const deleteRecipe = async (req: Request, res: Response): Promise<Response> => {
  try {
    const data = await recipeService.deleteRecipe(String(req.params.menuId ?? ""));
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to delete recipe");
  }
};
