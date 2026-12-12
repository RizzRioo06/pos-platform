import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as modifierService from "../services/modifier.service";

// Modifier Group Controllers

export const listModifierGroups = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const includeInactive = _req.query.includeInactive === "true";
    const groups = await modifierService.listModifierGroups(includeInactive);
    successResponse(res, "Modifier groups fetched", groups);
  } catch (error) {
    next(error as Error);
  }
};

export const getModifierGroupById = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const group = await modifierService.getModifierGroupById(req.params.id as string);
    successResponse(res, "Modifier group fetched", group);
  } catch (error) {
    next(error as Error);
  }
};

export const createModifierGroup = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const group = await modifierService.createModifierGroup(req.body);
    successResponse(res, "Modifier group created", group, 201);
  } catch (error) {
    next(error as Error);
  }
};

export const updateModifierGroup = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const group = await modifierService.updateModifierGroup(req.params.id as string, req.body);
    successResponse(res, "Modifier group updated", group);
  } catch (error) {
    next(error as Error);
  }
};

export const deleteModifierGroup = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const group = await modifierService.deleteModifierGroup(req.params.id as string);
    successResponse(res, "Modifier group deleted", group);
  } catch (error) {
    next(error as Error);
  }
};

// Modifier Option Controllers

export const createModifierOption = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const option = await modifierService.createModifierOption(
      req.params.groupId as string,
      req.body,
    );
    successResponse(res, "Modifier option created", option, 201);
  } catch (error) {
    next(error as Error);
  }
};

export const updateModifierOption = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const option = await modifierService.updateModifierOption(req.params.id as string, req.body);
    successResponse(res, "Modifier option updated", option);
  } catch (error) {
    next(error as Error);
  }
};

export const deleteModifierOption = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const option = await modifierService.deleteModifierOption(req.params.id as string);
    successResponse(res, "Modifier option deleted", option);
  } catch (error) {
    next(error as Error);
  }
};

// Menu Item Modifier Controllers

export const getMenuItemModifiers = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const includeInactive = req.query.includeInactive === "true";
    const modifiers = await modifierService.getMenuItemModifiers(
      req.params.menuId as string,
      includeInactive,
    );
    successResponse(res, "Menu item modifiers fetched", modifiers);
  } catch (error) {
    next(error as Error);
  }
};

export const assignModifierGroupsToMenuItem = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await modifierService.assignModifierGroupsToMenuItem(
      req.params.menuId as string,
      {
        modifierGroupIds: req.body.modifierGroupIds,
        assignments: req.body.assignments,
      },
    );
    successResponse(res, "Modifier groups assigned to menu item", result);
  } catch (error) {
    next(error as Error);
  }
};
