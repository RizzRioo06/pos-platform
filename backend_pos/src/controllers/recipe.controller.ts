import { Request, Response } from "express";
import * as recipeService from "../services/recipe.service";

export const createRecipe = async (req: Request, res: Response): Promise<Response> => {
  const data = await recipeService.createRecipe(req.body ?? {});
  return res.status(201).json({ success: true, data });
};

export const getRecipeByMenuId = async (req: Request, res: Response): Promise<Response> => {
  const data = await recipeService.getRecipeByMenuId(String(req.params.menuId ?? ""));
  return res.json({ success: true, data });
};

export const updateRecipe = async (req: Request, res: Response): Promise<Response> => {
  const data = await recipeService.updateRecipe(String(req.params.menuId ?? ""), req.body ?? {});
  return res.json({ success: true, data });
};

export const deleteRecipe = async (req: Request, res: Response): Promise<Response> => {
  const data = await recipeService.deleteRecipe(String(req.params.menuId ?? ""));
  return res.json({ success: true, data });
};
