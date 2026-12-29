/**
 * Payment Controller
 *
 * REST endpoint handlers for payment operations.
 */

import { Request, Response, NextFunction } from "express";
import {
  getPaymentByOrderNumber,
  getOrderGroupPaymentReview,
  confirmPayment,
  confirmOrderGroupPayment,
} from "../services/payment.service";
import {
  orderNumberParamSchema,
  confirmPaymentSchema,
  confirmOrderGroupPaymentSchema,
} from "../validators/payment.validator";

// ============================================================================
// Exported Controllers
// ============================================================================

/**
 * GET /api/v1/payments/:orderId
 * Get payment information for an order
 */
export async function handleGetPayment(req: Request, res: Response, next: NextFunction) {
  try {
    const { orderId } = orderNumberParamSchema.parse({
      orderId: req.params.orderId,
    });

    const payment = await getPaymentByOrderNumber(orderId);
    res.set("Cache-Control", "no-store");

    res.json({
      success: true,
      data: payment,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleGetOrderGroupPaymentReview(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const { orderId } = orderNumberParamSchema.parse(req.params);
    res.set("Cache-Control", "no-store");
    res.json({ success: true, data: await getOrderGroupPaymentReview(orderId) });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/payments/:orderId/confirm
 * Confirm payment for an order
 */
export async function handleConfirmPayment(req: Request, res: Response, next: NextFunction) {
  try {
    const { orderId } = orderNumberParamSchema.parse({
      orderId: req.params.orderId,
    });

    const validated = confirmPaymentSchema.parse(req.body);
    const payment = await confirmPayment(orderId, validated, req.user?.id);

    res.json({
      success: true,
      message: "Payment confirmed successfully",
      data: payment,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleConfirmOrderGroupPayment(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const validated = confirmOrderGroupPaymentSchema.parse(req.body);
    const payment = await confirmOrderGroupPayment(validated, req.user?.id);

    res.json({
      success: true,
      message: "Payment group confirmed successfully",
      data: payment,
    });
  } catch (error) {
    next(error);
  }
}
