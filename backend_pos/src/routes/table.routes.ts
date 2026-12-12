/**
 * Table Routes
 *
 * Endpoints for table management operations.
 */

import { Router } from "express";
import {
  handleGetAllTables,
  handleGetTableById,
  handleCreateTable,
  handleUpdateTable,
  handleDeleteTable,
  handleToggleTableStatus,
} from "../controllers/table.controller";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

// ============================================================================
// Public Routes
// ============================================================================

/**
 * GET /api/v1/tables
 * Get all active tables (for QR code display, ordering, etc.)
 */
router.get("/", handleGetAllTables);

/**
 * GET /api/v1/tables/:id
 * Get a single table details
 */
router.get("/:id", handleGetTableById);

// ============================================================================
// Admin Only Routes (Auth Required)
// ============================================================================

/**
 * POST /api/v1/tables
 * Create a new table
 */
router.post("/", requireAuth, requireAdmin, handleCreateTable);

/**
 * PATCH /api/v1/tables/:id
 * Update table details
 */
router.patch("/:id", requireAuth, requireAdmin, handleUpdateTable);

/**
 * PATCH /api/v1/tables/:id/toggle
 * Toggle table active/inactive status
 */
router.patch("/:id/toggle", requireAuth, requireAdmin, handleToggleTableStatus);

/**
 * DELETE /api/v1/tables/:id
 * Delete a table
 */
router.delete("/:id", requireAuth, requireAdmin, handleDeleteTable);

export default router;
