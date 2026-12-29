import type { Prisma } from "@prisma/client";

// Serialize the balance read and all dependent FIFO writes for one ingredient.
// Always take this lock before reading batches or editable restock details.
export async function lockIngredient(tx: Prisma.TransactionClient, id: number) {
  await tx.$queryRaw`SELECT id FROM ingredients WHERE id=${id} FOR UPDATE`;
}
