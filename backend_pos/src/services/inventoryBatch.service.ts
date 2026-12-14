import type { Prisma } from "@prisma/client";
import { ApiError } from "../utils/errors";

export interface BatchUsageLine {
  inventory_batch_id: number;
  quantity: number;
  unit_cost: number;
  total_cost: number;
}

export const createBatch = async (
  tx: Prisma.TransactionClient,
  payload: {
    ingredientId: number;
    quantity: number;
    unit_cost: number;
    total_cost: number;
    purchased_at: Date;
  },
) => {
  return tx.inventoryBatch.create({
    data: {
      ingredient_id: payload.ingredientId,
      original_quantity: payload.quantity,
      remaining_quantity: payload.quantity,
      unit_cost: payload.unit_cost,
      total_cost: payload.total_cost,
      purchased_at: payload.purchased_at,
    },
  });
};

export const consumeFIFO = async (
  tx: Prisma.TransactionClient,
  payload: {
    ingredientId: number;
    quantity: number;
  },
): Promise<BatchUsageLine[]> => {
  const batches = await tx.inventoryBatch.findMany({
    where: {
      ingredient_id: payload.ingredientId,
      remaining_quantity: { gt: 0 },
    },
    orderBy: [{ purchased_at: "asc" }, { id: "asc" }],
  });

  const totalRemaining = batches.reduce((sum, batch) => sum + batch.remaining_quantity, 0);
  if (totalRemaining < payload.quantity) {
    throw new ApiError(400, "Insufficient FIFO stock batches");
  }

  let remainingToConsume = payload.quantity;
  const usageLines: BatchUsageLine[] = [];

  for (const batch of batches) {
    if (remainingToConsume <= 0) {
      break;
    }

    const takeQty = Math.min(batch.remaining_quantity, remainingToConsume);
    const newRemaining = batch.remaining_quantity - takeQty;

    await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: { remaining_quantity: newRemaining },
    });

    usageLines.push({
      inventory_batch_id: batch.id,
      quantity: takeQty,
      unit_cost: batch.unit_cost,
      total_cost: takeQty * batch.unit_cost,
    });

    remainingToConsume -= takeQty;
  }

  if (remainingToConsume > 0) {
    throw new ApiError(500, "FIFO consumption did not complete");
  }

  return usageLines;
};
