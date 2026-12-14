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
import { requireAuth } from "../middleware/auth.middleware";

const router = express.Router();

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
