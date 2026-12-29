import { customerRef } from "../validators/customerProfile.validator";
import { ApiError } from "../utils/errors";
import { env } from "../config/env";
import { invalidateRestaurantMenuCaches } from "../services/customerMenuCache.service";
/**
 * Order Controller
 *
 * REST endpoint handlers for order operations.
 */

import { Request, Response, NextFunction } from "express";
import {
  createOrder,
  listOrders,
  listActiveTableOrders,
  listPublicOrdersByIds,
  getOrderById,
  updateOrderStatus,
  updateOrderDeliveryFee,
  addOrderItem,
  cancelOrder,
  cancelOrderItems,
} from "../services/order.service";
import { emitOrderCreated, emitOrderDeleted, emitOrderUpdated } from "../socket";
import {
  createOrderSchema,
  orderListQuery,
  updateOrderStatusSchema,
  updateOrderDeliveryFeeSchema,
  addOrderItemSchema,
  cancelOrderItemsSchema,
  orderIdParamSchema,
} from "../validators/order.validator";

// ============================================================================
// Exported Controllers
// ============================================================================

/**
 * POST /api/v1/orders
 * Create a new order
 */
export async function handleCreateOrder(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.body?.customerProfile !== undefined && req.user?.role !== "ADMIN")
      throw new ApiError(403, "Only admins can link customer profiles.");
    const validated = createOrderSchema.parse(req.body);
    const customerProfile = customerRef.optional().parse(req.body?.customerProfile);
    const idempotencyKey = req.header("Idempotency-Key") ?? req.header("idempotency-key") ?? null;
    const result = await createOrder(validated, {
      idempotencyKey,
      publicOrder: !req.user,
      customerProfile,
      actorId: req.user?.id,
    });
    const { order } = result;

    if (result.created) {
      if (order.items.some((item) => item.trackedAtSale))
        await invalidateRestaurantMenuCaches();
      try {
        emitOrderCreated(order);
      } catch {
        // Socket is optional for REST responses
      }
    }

    res.status(result.created ? 201 : 200).json({
      success: true,
      data: order,
      ...(env.stripe && !req.user && idempotencyKey ? {stripeSandbox:true} : {}),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/orders
 * List all orders
 */
export async function handleListOrders(req: Request, res: Response, next: NextFunction) {
  try {
    const { orders, nextCursor } = await listOrders(orderListQuery.parse(req.query));
    res.json({ success: true, data: orders, nextCursor });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/orders/public/active
 * Public table flow: list active dine-in orders for a table.
 */
export async function handleListPublicActiveTableOrders(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const tableId = typeof req.query.tableId === "string" ? req.query.tableId : "";
    const orders = await listActiveTableOrders(tableId);

    res.json({
      success: true,
      data: orders,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/orders/public/status
 * Public customer flow: list current statuses for submitted customer orders.
 */
export async function handleListPublicOrderStatuses(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const rawIds = typeof req.query.ids === "string" ? req.query.ids : "";
    const ids = rawIds
      .split(",")
      .map((id) => id.trim())
      .filter((id) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id),
      )
      .slice(0, 50);
    const orders = await listPublicOrdersByIds(ids);

    res.json({
      success: true,
      data: orders,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/orders/:id
 * Get a single order
 */
export async function handleGetOrderById(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = orderIdParamSchema.parse({ id: req.params.id });
    const order = await getOrderById(id);

    res.json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/orders/:id/status
 * Update order status
 */
export async function handleUpdateOrderStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = orderIdParamSchema.parse({ id: req.params.id });
    const validated = updateOrderStatusSchema.parse(req.body);

    const order = await updateOrderStatus(id, validated.status, req.user?.id);
    if (validated.status === "CANCELLED") await invalidateRestaurantMenuCaches();

    try {
      emitOrderUpdated(order);
    } catch {
      // Socket is optional for REST responses
    }

    res.json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/orders/:id/delivery-fee
 * Update delivery fee for a delivery order
 */
export async function handleUpdateOrderDeliveryFee(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const { id } = orderIdParamSchema.parse({ id: req.params.id });
    const validated = updateOrderDeliveryFeeSchema.parse(req.body);

    const order = await updateOrderDeliveryFee(id, validated.deliveryFee, req.user?.id);

    try {
      emitOrderUpdated(order);
    } catch {
      // Socket is optional for REST responses
    }

    res.json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/orders/:id/items
 * Add an item or manual charge to an unpaid order
 */
export async function handleAddOrderItem(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = orderIdParamSchema.parse({ id: req.params.id });
    const validated = addOrderItemSchema.parse(req.body);

    const order = await addOrderItem(id, validated, req.user?.id);
    await invalidateRestaurantMenuCaches();

    try {
      emitOrderUpdated(order);
    } catch {
      // Socket is optional for REST responses
    }

    res.status(201).json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/orders/:id/cancel
 * Cancel an order
 */
export async function handleCancelOrder(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = orderIdParamSchema.parse({ id: req.params.id });
    const order = await cancelOrder(id, req.user?.id);
    await invalidateRestaurantMenuCaches();

    try {
      emitOrderUpdated(order);
      emitOrderDeleted(order);
    } catch {
      // Socket is optional for REST responses
    }

    res.json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/orders/:id/items/cancel
 * Cancel selected items within an order.
 */
export async function handleCancelOrderItems(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = orderIdParamSchema.parse({ id: req.params.id });
    const validated = cancelOrderItemsSchema.parse(req.body);
    const order = await cancelOrderItems(id, validated.orderItemIds, req.user?.id);
    await invalidateRestaurantMenuCaches();

    try {
      emitOrderUpdated(order);
    } catch {
      // Socket is optional for REST responses
    }

    res.json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
}
