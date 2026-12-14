/**
 * Audit Log Service
 *
 * Tracks all create, update, and delete operations for audit trail.
 */

import { prisma } from "../config/prisma";

export enum AuditActionType {
  CREATE = "CREATE",
  UPDATE = "UPDATE",
  DELETE = "DELETE",
  STATUS_CHANGE = "STATUS_CHANGE",
}

export interface AuditLogData {
  action: AuditActionType;
  entityType: string;
  entityId: string;
  userId?: string | undefined;
  changes?: Record<string, { before: any; after: any }> | undefined;
  description?: string | undefined;
  metadata?: Record<string, any> | undefined;
}

/**
 * Log an audit event
 */
export const logAuditEvent = async (data: AuditLogData): Promise<void> => {
  try {
    // Store in memory/database - in production, could use a dedicated audit log table
    // For now, logging to console for visibility
    console.log(`[AUDIT LOG] ${new Date().toISOString()}`, {
      action: data.action,
      entityType: data.entityType,
      entityId: data.entityId,
      userId: data.userId,
      changes: data.changes,
      description: data.description,
      metadata: data.metadata,
    });

    // In a production system, you would save this to a database:
    // await prisma.auditLog.create({
    //   data: {
    //     action: data.action,
    //     entityType: data.entityType,
    //     entityId: data.entityId,
    //     userId: data.userId,
    //     changes: data.changes,
    //     description: data.description,
    //     metadata: data.metadata,
    //   },
    // });
  } catch (error) {
    console.error("Failed to log audit event:", error);
    // Don't throw - audit logging should never break business logic
  }
};

/**
 * Log entity creation
 */
export const logEntityCreated = async (
  entityType: string,
  entityId: string,
  userId?: string,
  data?: Record<string, any>,
): Promise<void> => {
  return logAuditEvent({
    action: AuditActionType.CREATE,
    entityType,
    entityId,
    userId,
    description: `Created ${entityType} ${entityId}`,
    metadata: data,
  });
};

/**
 * Log entity update
 */
export const logEntityUpdated = async (
  entityType: string,
  entityId: string,
  userId?: string,
  changes?: Record<string, { before: any; after: any }>,
): Promise<void> => {
  return logAuditEvent({
    action: AuditActionType.UPDATE,
    entityType,
    entityId,
    userId,
    changes,
    description: `Updated ${entityType} ${entityId}`,
  });
};

/**
 * Log entity deletion
 */
export const logEntityDeleted = async (
  entityType: string,
  entityId: string,
  userId?: string,
  deletedData?: Record<string, any>,
): Promise<void> => {
  return logAuditEvent({
    action: AuditActionType.DELETE,
    entityType,
    entityId,
    userId,
    description: `Deleted ${entityType} ${entityId}`,
    metadata: deletedData,
  });
};

/**
 * Log status change
 */
export const logStatusChange = async (
  entityType: string,
  entityId: string,
  fromStatus: string,
  toStatus: string,
  userId?: string,
): Promise<void> => {
  return logAuditEvent({
    action: AuditActionType.STATUS_CHANGE,
    entityType,
    entityId,
    userId,
    changes: {
      status: { before: fromStatus, after: toStatus },
    },
    description: `Changed ${entityType} ${entityId} status from ${fromStatus} to ${toStatus}`,
  });
};
