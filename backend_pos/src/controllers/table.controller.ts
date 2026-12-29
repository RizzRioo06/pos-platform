/**
 * Table Controller
 *
 * REST endpoint handlers for table management operations.
 */

import { Request, Response, NextFunction } from "express";
import * as tableService from "../services/table.service";
import { ApiError } from "../utils/errors";

// ============================================================================
// Exported Controllers
// ============================================================================

/**
 * GET /api/v1/tables
 * Get all tables
 */
export async function handleGetAllTables(req: Request, res: Response, next: NextFunction) {
  try {
    const { limit = "50", offset = "0" } = req.query;
    const pagination = {
      limit: Math.min(Math.max(1, parseInt(String(limit)) || 50), 500),
      offset: Math.max(0, parseInt(String(offset)) || 0),
    };

    const tables = await tableService.getAllTables();
    const paginatedTables = tables.slice(pagination.offset, pagination.offset + pagination.limit);

    res.json({
      success: true,
      data: paginatedTables,
      pagination: {
        ...pagination,
        total: tables.length,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/tables/:id
 * Get a single table
 */
export async function handleGetTableById(req: Request, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);

    if (!id) {
      throw new ApiError(400, "Table ID is required");
    }

    const table = await tableService.getTableById(id);

    res.json({
      success: true,
      data: table,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/tables
 * Create a new table
 */
export async function handleCreateTable(req: Request, res: Response, next: NextFunction) {
  try {
    const { name, isActive, availabilityMode } = req.body;

    if (!name || typeof name !== "string") {
      throw new ApiError(400, "Table name is required");
    }

    const table = await tableService.createTable({
      name,
      isActive,
      availabilityMode,
      deliveryLink: req.body.deliveryLink,
    });

    res.status(201).json({
      success: true,
      data: table,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/tables/:id
 * Update a table
 */
export async function handleUpdateTable(req: Request, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);

    if (!id) {
      throw new ApiError(400, "Table ID is required");
    }

    const { name, isActive, availabilityMode } = req.body;

    const table = await tableService.updateTable(id, { name, isActive, availabilityMode });

    res.json({
      success: true,
      data: table,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/v1/tables/:id
 * Delete a table
 */
export async function handleDeleteTable(req: Request, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);

    if (!id) {
      throw new ApiError(400, "Table ID is required");
    }

    const table = await tableService.deleteTable(id, req.user?.id);

    res.json({
      success: true,
      data: table,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/tables/:id/toggle
 * Toggle table active/inactive status
 */
export async function handleToggleTableStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);

    if (!id) {
      throw new ApiError(400, "Table ID is required");
    }

    const table = await tableService.toggleTableStatus(id);

    res.json({
      success: true,
      data: table,
    });
  } catch (error) {
    next(error);
  }
}
