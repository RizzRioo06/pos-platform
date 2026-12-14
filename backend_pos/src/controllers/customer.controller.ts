import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as customerMenuService from "../services/customerMenu.service";

export const getCustomerMenu = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const menu = await customerMenuService.getCustomerMenu();
    successResponse(res, "Customer menu fetched", menu);
  } catch (error) {
    next(error as Error);
  }
};
