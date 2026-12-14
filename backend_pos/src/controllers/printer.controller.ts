import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import { networkPrintSchema } from "../validators/printer.validator";
import * as printerService from "../services/printer.service";

export const handleNetworkPrint = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const input = networkPrintSchema.parse(req.body);
    await printerService.printNetworkEscPos(input);
    successResponse(res, "Network print sent", { printed: true });
  } catch (error) {
    next(error as Error);
  }
};
