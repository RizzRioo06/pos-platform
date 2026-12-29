/**
 * Payment Routes
 *
 * Routes for payment operations.
 */

import express from "express";
import {
  handleGetPayment,
  handleGetOrderGroupPaymentReview,
  handleConfirmPayment,
  handleConfirmOrderGroupPayment,
} from "../controllers/payment.controller";
import { z } from "zod";
import {
  adjustBill,
  adjustmentInput,
  createPromotion,
  disablePromotion,
  promotionInput,
  promotions,
} from "../services/discount.service";
import { successResponse } from "../utils/response";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

import {
  collectShare,
  collectInput,
  returnShare,
  returnInput,
} from "../services/splitPayment.service";

const router = express.Router();

router.post("/:orderId/split", requireAuth, async (req, res) => {
  const result = await collectShare(
    z.string().uuid().parse(req.params.orderId),
    collectInput.parse(req.body),
    req.user!.id,
  );
  successResponse(res, "Payment recorded", result);
});
router.post("/:orderId/split/return", requireAuth, requireAdmin, async (req, res) => {
  const result = await returnShare(
    z.string().uuid().parse(req.params.orderId),
    returnInput.parse(req.body),
    req.user!.id,
  );
  successResponse(res, "Return recorded", result);
});

router.get("/promotions", requireAuth, requireAdmin, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  successResponse(res, "Available promotions", await promotions());
});
router.post("/promotions", requireAuth, requireAdmin, async (req, res) => {
  await createPromotion(promotionInput.parse(req.body), req.user!.id);
  successResponse(res, "Promotion saved", await promotions(), 201);
});
router.patch("/promotions/:id/disable", requireAuth, requireAdmin, async (req, res) => {
  await disablePromotion(z.string().uuid().parse(req.params.id), req.user!.id);
  successResponse(res, "Promotion disabled", await promotions());
});
router.post("/:orderId/discount/preview", requireAuth, requireAdmin, async (req, res) => {
  successResponse(
    res,
    "Discount preview",
    await adjustBill(
      z.string().uuid().parse(req.params.orderId),
      adjustmentInput.parse(req.body),
      req.user!.id,
      false,
    ),
  );
});
router.patch("/:orderId/discount", requireAuth, requireAdmin, async (req, res) => {
  successResponse(
    res,
    "Bill updated",
    await adjustBill(
      z.string().uuid().parse(req.params.orderId),
      adjustmentInput.parse(req.body),
      req.user!.id,
      true,
    ),
  );
});

router.patch("/confirm", requireAuth, handleConfirmOrderGroupPayment);
router.get("/:orderId/review", requireAuth, handleGetOrderGroupPaymentReview);

/**
 * GET /api/v1/payments/:orderId
 * Get payment information for an order
 * Auth: Required
 */
router.get("/:orderId", requireAuth, handleGetPayment);

/**
 * PATCH /api/v1/payments/:orderId/confirm
 * Confirm payment for an order
 * Auth: Required
 */
router.patch("/:orderId/confirm", requireAuth, handleConfirmPayment);

export default router;
