import { z } from "zod";
import { recordRetailReturn, returnRequest } from "../services/retailReturn.service";
import { successResponse } from "../utils/response";
/**
 * Order Routes
 *
 * Endpoints for order operations.
 */

import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  handleCreateOrder,
  handleListOrders,
  handleListPublicActiveTableOrders,
  handleListPublicOrderStatuses,
  handleGetOrderById,
  handleUpdateOrderStatus,
  handleUpdateOrderDeliveryFee,
  handleAddOrderItem,
  handleCancelOrder,
  handleCancelOrderItems,
} from "../controllers/order.controller";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

const createOrderLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many order attempts. Please wait a moment and try again.",
    errors: [],
  },
});

// ============================================================================
// Public Routes
// ============================================================================

/**
 * POST /api/v1/orders
 * Create a new order (customer can place order without authentication)
 */
router.post("/", createOrderLimiter, handleCreateOrder);

/**
 * GET /api/v1/orders/public/active
 * Public customer flow for dine-in shared orders.
 */
router.get("/public/active", handleListPublicActiveTableOrders);

/**
 * GET /api/v1/orders/public/status
 * Public customer flow for submitted order status checks.
 */
router.get("/public/status", handleListPublicOrderStatuses);

// ============================================================================
// Authenticated Routes
// ============================================================================

/**
 * POST /api/v1/orders/manual
 * Create an order entered by an authenticated admin or waiter.
 *
 * This deliberately uses the same controller/service as customer orders so
 * pricing, stock checks, modifier validation, print jobs, and socket events
 * cannot drift between the two entry points.
 */
router.post("/manual", requireAuth, handleCreateOrder);
router.post("/:id/returns", requireAuth, requireAdmin, async (req, res) => {
  const result = await recordRetailReturn(
    z.string().uuid().parse(req.params.id),
    returnRequest.parse(req.body),
    req.user!.id,
  );
  successResponse(res, "Return recorded", result, 201);
});

/**
 * GET /api/v1/orders
 * List all orders
 */
router.get("/", requireAuth, handleListOrders);

/**
 * GET /api/v1/orders/:id
 * Get a single order
 */
router.get("/:id", requireAuth, handleGetOrderById);

/**
 * PATCH /api/v1/orders/:id/status
 * Update order status
 */
router.patch("/:id/status", requireAuth, handleUpdateOrderStatus);
router.patch("/:id/delivery-fee", requireAuth, handleUpdateOrderDeliveryFee);
router.post("/:id/items", requireAuth, handleAddOrderItem);
router.patch("/:id/items/cancel", requireAuth, handleCancelOrderItems);

/**
 * PATCH /api/v1/orders/:id/cancel
 * Cancel an order
 */
router.patch("/:id/cancel", requireAuth, handleCancelOrder);

export default router;
