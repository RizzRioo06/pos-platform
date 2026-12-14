import { Response } from "express";

export const successResponse = <T>(
  res: Response,
  message: string,
  data: T,
  status = 200,
): Response => {
  return res.status(status).json({
    success: true,
    message,
    data,
  });
};

export const errorResponse = (
  res: Response,
  message: string,
  errors: string[] = [],
  status = 500,
  extra?: Record<string, unknown>,
): Response => {
  return res.status(status).json({
    success: false,
    message,
    errors,
    ...extra,
  });
};
