import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as categoryService from "../services/category.service";

export const listCategories = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const categories = await categoryService.listCategories();
    successResponse(res, "Categories fetched", categories);
  } catch (error) {
    next(error as Error);
  }
};

export const createCategory = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const category = await categoryService.createCategory(req.body);
    successResponse(res, "Category created", category, 201);
  } catch (error) {
    next(error as Error);
  }
};

export const updateCategory = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const id = req.params.id as string;
    const category = await categoryService.updateCategory(id, req.body);
    successResponse(res, "Category updated", category);
  } catch (error) {
    next(error as Error);
  }
};

export const deleteCategory = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const id = req.params.id as string;
    const category = await categoryService.deleteCategory(id);
    successResponse(res, "Category deleted", category);
  } catch (error) {
    next(error as Error);
  }
};
