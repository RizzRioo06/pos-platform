import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import * as qrService from "../services/qr.service";

export const resolveBaseUrl = (req: Request): string => {
  const requested = req.query.baseUrl;
  if (requested !== undefined) {
    if (typeof requested !== "string") throw new ApiError(400, "Invalid QR base URL");
    try {
      const url = new URL(requested);
      if (
        url.origin !== env.QR_BASE_URL ||
        url.pathname !== "/" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        throw new Error("Invalid destination");
      }
    } catch {
      throw new ApiError(400, "QR destination must match the configured public URL");
    }
  }
  return env.QR_BASE_URL;
};

export const getTableQr = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const baseUrl = resolveBaseUrl(req);
    const image = await qrService.getTableQrImage(req.params.tableId as string, baseUrl);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Content-Type", "image/svg+xml");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(image);
  } catch (error) {
    next(error as Error);
  }
};

export const getShopQr = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const baseUrl = resolveBaseUrl(req);
    const png = await qrService.getShopQrPng(baseUrl);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Content-Type", "image/png");
    res.send(png);
  } catch (error) {
    next(error as Error);
  }
};

export const getDeliveryQr = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const baseUrl = resolveBaseUrl(req);
    const png = await qrService.getDeliveryQrPng(baseUrl);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Content-Type", "image/png");
    res.send(png);
  } catch (error) {
    next(error as Error);
  }
};
