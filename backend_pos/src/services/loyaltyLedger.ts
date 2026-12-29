import { orderRefunds } from "./salesReporting";
import { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;
type Entry = Prisma.LoyaltyEntryCreateManyInput;

// Every caller holds the shop lock. Advance the member revision even if a refund
// brings the balance back to a value a cashier has seen before.
export async function appendEntries(tx: Tx, entries: Entry[]) {
  if (!entries.length) return;
  await tx.loyaltyEntry.createMany({ data: entries });
  await tx.loyaltyMember.updateMany({
    where: { customerId: { in: [...new Set(entries.map((e) => e.customerId))] } },
    data: { version: { increment: 1 } },
  });
}

export async function awardOrders(tx: Tx, orderIds: string[], actorId?: string) {
  const program = await tx.loyaltyProgram.findUnique({ where: { id: "shop" } });
  if (!program?.enabled) return;
  const links = await tx.customerOrder.findMany({
    where: {
      orderId: { in: orderIds },
      customer: { isActive: true, membership: { active: true } },
      order: { paymentStatus: "PAID", status: { not: "CANCELLED" }, loyaltySale: null },
    },
    select: { customerId: true, orderId: true, order: { select: { grandTotal: true } } },
  });
  const sales = links
    .map(({ customerId, orderId, order }) => ({
      customerId,
      orderId,
      spendPerPoint: program.spendPerPoint,
      points: order.grandTotal.divToInt(program.spendPerPoint).toNumber(),
    }))
    .filter((row) => row.points > 0);
  if (!sales.length) return;
  await tx.loyaltySale.createMany({ data: sales });
  await appendEntries(
    tx,
    sales.map(({ customerId, orderId, points }) => ({
      customerId,
      orderId,
      points,
      action: "EARN",
      actorId: actorId ?? null,
    })),
  );
}

// Only orders awarded at settlement can transfer points. Keep the original
// conversion rate and remaining points even while a link is absent.
export async function moveAward(
  tx: Tx,
  orderId: string,
  customerId: string | null,
  actorId: string,
) {
  const sale = await tx.loyaltySale.findUnique({ where: { orderId } });
  if (!sale || sale.customerId === customerId) return;
  const recipient = customerId
    ? await tx.loyaltyMember.findUnique({
        where: { customerId, active: true, joinedAt: { lte: sale.createdAt } },
        select: { customerId: true },
      })
    : null;
  const next = recipient?.customerId ?? null;
  if (next === sale.customerId) return;
  await tx.loyaltySale.update({ where: { orderId }, data: { customerId: next } });
  if (!sale.points) return;
  const entries: Entry[] = [];
  if (sale.customerId)
    entries.push({
      customerId: sale.customerId,
      action: "UNLINK",
      points: -sale.points,
      orderId,
      actorId,
    });
  if (next)
    entries.push({ customerId: next, action: "LINK", points: sale.points, orderId, actorId });
  await appendEntries(tx, entries);
}

// Recompute from cumulative settled refunds. Repeated events and equal-price
// exchanges produce no delta. A shared refund reduces each order's eligible
// spend proportionally for loyalty only, without assigning a financial refund.
export async function reconcileAwards(tx: Tx, orderIds: string[], actorId?: string) {
  const sales = await tx.loyaltySale.findMany({ where: { orderId: { in: orderIds } } });
  if (!sales.length) return;
  const rows = await tx.$queryRaw<{ orderId: string; points: number }[]>`
    SELECT o.id AS "orderId", GREATEST(0, CASE WHEN refunds.split>0 AND refunds.bill>0 THEN
       DIV((o."grandTotal"-refunds.individual)*refunds.bill-refunds.split*o."grandTotal",
           a."spendPerPoint"*refunds.bill)
       ELSE DIV(o."grandTotal"-refunds.individual,a."spendPerPoint") END)::int AS points
    FROM "LoyaltySale" a JOIN "Order" o ON o.id=a."orderId" ${orderRefunds}
    WHERE a."orderId" IN (${Prisma.join(sales.map((s) => Prisma.sql`${s.orderId}::uuid`))})`;
  const entries: Entry[] = [];
  const byId = new Map(sales.map((s) => [s.orderId, s]));
  for (const { orderId, points } of rows) {
    const sale = byId.get(orderId)!;
    const delta = points - sale.points;
    if (!delta) continue;
    await tx.loyaltySale.update({ where: { orderId }, data: { points } });
    if (sale.customerId)
      entries.push({
        customerId: sale.customerId,
        orderId,
        points: delta,
        action: delta < 0 ? "REFUND" : "RESTORE",
        actorId: actorId ?? null,
      });
  }
  await appendEntries(tx, entries);
}
