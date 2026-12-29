import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import * as authService from "../services/auth.service";

export const login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, password, rememberDevice } = req.body as {
      email: string;
      password: string;
      rememberDevice?: boolean;
    };
    const result = await authService.login(email, password, Boolean(rememberDevice));
    successResponse(res, "Login successful", result);
  } catch (error) {
    next(error as Error);
  }
};

export const me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = req.user?.id as string;
    const user = await authService.getMe(userId);
    successResponse(res, "Profile fetched", user);
  } catch (error) {
    next(error as Error);
  }
};

export const logout = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    successResponse(res, "Logout successful", {});
  } catch (error) {
    next(error as Error);
  }
};

export const changePassword = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const userId = req.user?.id as string;
    const { oldPassword, newPassword } = req.body as {
      oldPassword: string;
      newPassword: string;
    };

    await authService.changePassword(userId, oldPassword, newPassword);
    successResponse(res, "Password updated", {});
  } catch (error) {
    next(error as Error);
  }
};

export const updateProfile = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const userId = req.user?.id as string;
    const user = await authService.updateProfile(userId, req.body);
    successResponse(res, "Profile updated", user);
  } catch (error) {
    next(error as Error);
  }
};

export const createWaiter = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const waiter = await authService.createWaiter(req.user!.id, req.body);
    successResponse(res, "Waiter account created", waiter, 201);
  } catch (error) {
    next(error as Error);
  }
};
