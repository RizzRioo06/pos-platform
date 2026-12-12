import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import * as qrService from "../services/qr.service";

const resolveBaseUrl = (req: Request): string => {
  const requestedBaseUrl = req.query.baseUrl;
  if (typeof requestedBaseUrl === "string" && requestedBaseUrl.trim()) {
    try {
      const url = new URL(requestedBaseUrl);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.toString().replace(/\/$/, "");
      }
    } catch {
      throw new ApiError(400, "Invalid QR base URL");
    }
  }

  if (env.QR_BASE_URL) {
    return env.QR_BASE_URL;
  }

  const host = req.get("host");
  if (!host) {
    throw new ApiError(500, "QR base URL is not configured");
  }

  return `${req.protocol}://${host}`;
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
