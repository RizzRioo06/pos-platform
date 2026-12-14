import { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/errors";
import { successResponse } from "../utils/response";

export const uploadImage = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.file) {
      throw new ApiError(400, "Image file is required");
    }

    const publicUrl = `/uploads/images/${req.file.filename}`;

    successResponse(res, "Image uploaded", { url: publicUrl });
  } catch (error) {
    next(error as Error);
  }
};
