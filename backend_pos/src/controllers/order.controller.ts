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
  updateOrderStatusSchema,
  updateOrderDeliveryFeeSchema,
  addOrderItemSchema,
  cancelOrderItemsSchema,
  orderIdParamSchema, // Add this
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
    const validated = createOrderSchema.parse(req.body);
    const idempotencyKey = req.header("Idempotency-Key") ?? req.header("idempotency-key") ?? null;
    const result = await createOrder(validated, {
      idempotencyKey,
      publicOrder: !req.user,
    });
    const { order } = result;

    if (result.created) {
      try {
        emitOrderCreated(order);
      } catch {
        // Socket is optional for REST responses
      }
    }

    res.status(result.created ? 201 : 200).json({
      success: true,
      data: order,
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
    const { orderType, status, paymentStatus, startDate, endDate, limit } = req.query;

    const filters: any = {};

    if (orderType) {
      filters.orderType = orderType;
    }

    if (status) {
      filters.status = status;
    }

    if (paymentStatus) {
      filters.paymentStatus = paymentStatus;
    }

    if (startDate) {
      filters.startDate = new Date(String(startDate));
    }

    if (endDate) {
      filters.endDate = new Date(String(endDate));
    }

    if (limit) {
      const parsedLimit = Number(limit);
      if (Number.isFinite(parsedLimit)) {
        filters.limit = parsedLimit;
      }
    }

    const orders = await listOrders(Object.keys(filters).length > 0 ? filters : undefined);

    res.json({
      success: true,
      data: orders,
    });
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

    const order = await updateOrderStatus(id, validated.status as any);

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

    const order = await updateOrderDeliveryFee(id, validated.deliveryFee);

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

    const order = await addOrderItem(id, validated);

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
    const order = await cancelOrder(id);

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
    const order = await cancelOrderItems(id, validated.orderItemIds);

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
