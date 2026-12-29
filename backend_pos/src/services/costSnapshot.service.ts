import { Prisma } from "@prisma/client";
import { latestReceiptJoin } from "./retailCost.service";

type Source = { orderItemId: string } | { adjustmentId: string } | { movementId: number };
export type CostEvent = { source: Source; menuItemId: string; quantity: number; kitchen: boolean };

// requested(seq, menu_id, units, pool) is supplied by each caller. A shared
// pool prices all lines in one submission against consecutive FIFO quantities.
// The current recipe preview uses a separate pool for each independent dish.
export const portionCosts = Prisma.sql`
  required AS (
    SELECT q.seq,q.menu_id,r.ingredient_id,r.quantity::numeric*q.units AS needed,
      COALESCE(SUM(r.quantity::numeric*q.units) OVER (
        PARTITION BY q.pool,r.ingredient_id ORDER BY q.seq
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS offset_qty
    FROM requested q JOIN recipe_items r ON r.menu_id=q.menu_id
  ), batches AS (
    SELECT ingredient_id, remaining_quantity::numeric AS available, unit_cost::numeric AS cost,
      COALESCE(SUM(remaining_quantity::numeric) OVER (
        PARTITION BY ingredient_id ORDER BY purchased_at, id
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS used_before
    FROM inventory_batches WHERE remaining_quantity > 0
      AND ingredient_id IN (SELECT ingredient_id FROM required)
  ), portions AS (
    SELECT r.seq,r.menu_id,r.ingredient_id,
      CASE WHEN i.is_active AND i.current_stock::numeric >= r.offset_qty+r.needed AND r.needed>0
             AND MAX(b.used_before+b.available) >= r.offset_qty+r.needed
        THEN SUM((LEAST(b.used_before+b.available,r.offset_qty+r.needed)
          - GREATEST(b.used_before,r.offset_qty))*b.cost)
      END AS cost
    FROM required r JOIN ingredients i ON i.id=r.ingredient_id
    LEFT JOIN batches b ON b.ingredient_id=r.ingredient_id
      AND b.used_before<r.offset_qty+r.needed AND b.used_before+b.available>r.offset_qty
    GROUP BY r.seq,r.menu_id,r.ingredient_id,r.offset_qty,r.needed,i.id
  )`;

export async function captureCosts(tx: Prisma.TransactionClient, events: CostEvent[]) {
  if (!events.length) return;
  const values = events.map(
    (e, seq) =>
      Prisma.sql`(${seq}::int,${e.menuItemId}::uuid,${e.quantity}::int,${e.kitchen}::boolean)`,
  );
  const costs = await tx.$queryRaw<{ seq: number; cost: Prisma.Decimal | null }[]>(Prisma.sql`
    WITH events(seq, menu_id, units, kitchen) AS (VALUES ${Prisma.join(values)}),
    requested AS (SELECT seq,menu_id,units,0 AS pool FROM events WHERE kitchen),
    ${portionCosts}
    SELECT q.seq, CASE WHEN COUNT(p.ingredient_id)=COUNT(p.cost) THEN SUM(p.cost) END AS cost
    FROM requested q LEFT JOIN portions p ON p.seq=q.seq GROUP BY q.seq
    UNION ALL
    SELECT e.seq,latest."unitCost"*e.units FROM events e JOIN "MenuItem" m ON m.id=e.menu_id
    ${latestReceiptJoin} WHERE NOT e.kitchen
  `);
  if (costs.length !== events.length) throw new Error("Incomplete operation cost snapshot");
  await tx.costSnapshot.createMany({
    data: costs.map(({ seq, cost }) => {
      const event = events[seq]!;
      return { ...event.source, basis: event.kitchen ? "RECIPE" : "RECEIPT", totalCost: cost };
    }),
  });
}
