/**
 * Table Service
 *
 * Service for managing restaurant tables (dine-in operations).
 * Handles CRUD operations and table availability management.
 */

import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import {
  isTableOpen,
  type TableAvailabilityMode,
  withTableAvailability,
} from "../utils/tableAvailability";
import { logEntityDeleted } from "./auditLog.service";

const parseId = (value: string, fieldName: string): string => {
  if (!value || typeof value !== "string") {
    throw new ApiError(400, `${fieldName} is required`);
  }
  const id = value.trim();
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(id)) {
    throw new ApiError(400, `${fieldName} must be a valid UUID`);
  }

  return id;
};

const normalizeString = (value: unknown, fieldName: string): string => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    throw new ApiError(400, `${fieldName} is required`);
  }
  return text;
};

const normalizeAvailabilityMode = (
  value: unknown,
  fallback: TableAvailabilityMode,
): TableAvailabilityMode => {
  if (value === undefined) return fallback;
  if (value === "AUTO" || value === "MANUAL_OPEN" || value === "MANUAL_CLOSED") return value;
  throw new ApiError(400, "Invalid table availability mode");
};

/**
 * Get all tables
 */
export const getAllTables = async () => {
  const tables = await prisma.table.findMany({
    orderBy: { name: "asc" },
  });
  const now = new Date();
  return tables.map((table) => withTableAvailability(table, now));
};

/**
 * Get a single table by ID
 */
export const getTableById = async (id: string) => {
  const tableId = parseId(id, "Table id");

  const table = await prisma.table.findUnique({
    where: { id: tableId },
  });

  if (!table) {
    throw new ApiError(404, "Table not found");
  }

  return withTableAvailability(table);
};

/**
 * Create a new table
 */
export const createTable = async (data: {
  name: string;
  isActive?: boolean;
  availabilityMode?: TableAvailabilityMode;
}) => {
  const name = normalizeString(data.name, "Table name");

  // Check for duplicate table name
  const existing = await prisma.table.findFirst({
    where: { name },
  });

  if (existing) {
    throw new ApiError(400, `Table with name "${name}" already exists`);
  }

  const availabilityMode = normalizeAvailabilityMode(
    data.availabilityMode,
    data.isActive === false ? "MANUAL_CLOSED" : "AUTO",
  );
  const table = await prisma.table.create({
    data: {
      name,
      isActive: availabilityMode !== "MANUAL_CLOSED",
      availabilityMode,
    },
  });
  return withTableAvailability(table);
};

/**
 * Update a table
 */
export const updateTable = async (
  id: string,
  data: {
    name?: string;
    isActive?: boolean;
    availabilityMode?: TableAvailabilityMode;
  },
) => {
  const tableId = parseId(id, "Table id");

  const existingTable = await prisma.table.findUnique({
    where: { id: tableId },
  });

  if (!existingTable) {
    throw new ApiError(404, "Table not found");
  }

  // If name is being updated, check for duplicates
  if (data.name) {
    const nameNormalized = normalizeString(data.name, "Table name");
    const duplicate = await prisma.table.findFirst({
      where: {
        name: nameNormalized,
        NOT: { id: tableId },
      },
    });

    if (duplicate) {
      throw new ApiError(400, `Table with name "${nameNormalized}" already exists`);
    }

    const availabilityMode = normalizeAvailabilityMode(
      data.availabilityMode,
      data.isActive === undefined
        ? existingTable.availabilityMode
        : data.isActive
          ? "MANUAL_OPEN"
          : "MANUAL_CLOSED",
    );
    const table = await prisma.table.update({
      where: { id: tableId },
      data: {
        name: nameNormalized,
        isActive: availabilityMode !== "MANUAL_CLOSED",
        availabilityMode,
      },
    });
    return withTableAvailability(table);
  }

  if (data.isActive !== undefined || data.availabilityMode !== undefined) {
    const availabilityMode = normalizeAvailabilityMode(
      data.availabilityMode,
      data.isActive ? "MANUAL_OPEN" : "MANUAL_CLOSED",
    );
    const table = await prisma.table.update({
      where: { id: tableId },
      data: {
        isActive: availabilityMode !== "MANUAL_CLOSED",
        availabilityMode,
      },
    });
    return withTableAvailability(table);
  }

  return withTableAvailability(existingTable);
};

/**
 * Delete a table
 */
export const deleteTable = async (id: string) => {
  const tableId = parseId(id, "Table id");

  const table = await prisma.table.findUnique({
    where: { id: tableId },
  });

  if (!table) {
    throw new ApiError(404, "Table not found");
  }

  const deleted = await prisma.table.delete({
    where: { id: tableId },
  });

  // Log the deletion
  await logEntityDeleted("Table", tableId, undefined, deleted);

  return deleted;
};

/**
 * Toggle table active status
 */
export const toggleTableStatus = async (id: string) => {
  const tableId = parseId(id, "Table id");

  const table = await prisma.table.findUnique({
    where: { id: tableId },
  });

  if (!table) {
    throw new ApiError(404, "Table not found");
  }

  const currentlyOpen = isTableOpen(table);
  const availabilityMode = currentlyOpen ? "MANUAL_CLOSED" : "MANUAL_OPEN";
  const updated = await prisma.table.update({
    where: { id: tableId },
    data: {
      isActive: !currentlyOpen,
      availabilityMode,
    },
  });
  return withTableAvailability(updated);
};
