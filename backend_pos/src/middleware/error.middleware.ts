import { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { JsonWebTokenError, TokenExpiredError } from "jsonwebtoken";
import multer from "multer";
import { ZodError } from "zod";
import { ApiError } from "../utils/errors";
import { errorResponse } from "../utils/response";
import { env } from "../config/env";

export const errorHandler = (
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): Response => {
  // eslint-disable-next-line no-console
  console.error(
    env.NODE_ENV === "production" || env.DEMO_HOSTED
      ? "Request failed. Error details withheld."
      : err,
  );
  if (err instanceof ApiError) {
    const extra: Record<string, unknown> = {};
    if (err.code) {
      extra.code = err.code;
    }
    if (err.details && typeof err.details === "object") {
      Object.assign(extra, err.details);
    }
    return errorResponse(res, err.message, err.errors, err.statusCode, extra);
  }

  if (err instanceof ZodError) {
    const messages = err.issues.map((issue) => issue.message);
    return errorResponse(res, "Validation error", messages, 400);
  }

  if (err instanceof TokenExpiredError || err instanceof JsonWebTokenError) {
    return errorResponse(res, "Invalid or expired token", [], 401);
  }

  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return errorResponse(res, "File too large. Max 5MB", [], 400);
    }
    return errorResponse(res, "File upload error", [], 400);
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return errorResponse(res, "Duplicate record", [], 409);
    }
    if (err.code === "P2025") {
      return errorResponse(res, "Record not found", [], 404);
    }
  }

  return errorResponse(res, "Internal server error", [], 500);
};
