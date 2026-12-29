import { NextFunction, Request, Response } from "express";
import { verifyToken } from "../utils/jwt";
import { ApiError } from "../utils/errors";

export const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
  res.setHeader("Cache-Control", "private, no-store");
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    next(new ApiError(401, "Authentication required"));
    return;
  }

  const token = authHeader.replace("Bearer ", "").trim();
  try {
    const payload = verifyToken(token);
    req.user = {
      id: payload.sub,
      role: payload.role,
    };
    next();
  } catch {
    next(new ApiError(401, "Invalid or expired token"));
  }
};

export const requireAdmin = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user) {
    next(new ApiError(401, "Authentication required"));
    return;
  }

  if (req.user.role !== "ADMIN") {
    next(new ApiError(403, "Admin access required"));
    return;
  }

  next();
};
