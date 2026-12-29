import { Prisma, type CashShift } from "@prisma/client";
import { z } from "zod";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { money } from "../validators/money";
import { lockShopOrders } from "./orderLock";
import { recordAuditEvent } from "./auditLog.service";

const activeSlot = 1;
const requestId = z.string().regex(/^[a-zA-Z0-9_-]{16,64}$/);
const revision = z.number().int().nonnegative().max(2147483647);
export const openSchema = z.strictObject({ openingFloat: money, requestId });
export const movementSchema = z.strictObject({
  kind: z.enum(["CASH_IN", "CASH_OUT", "CASH_REFUND"]),
  amount: money.positive(),
  reason: z.string().trim().min(1).max(160),
  revision,
  requestId,
});
export const closeSchema = z.strictObject({
  countedCash: z.number().nonnegative().max(9_999_999_999.99).multipleOf(0.01),
  revision,
});
export const shiftQuery = z.strictObject({
  shiftId: z.string().uuid().optional(),
  before: z.coerce.number().int().positive().max(2147483647).optional(),
  historyCursor: z.string().uuid().optional(),
});

type Tx = Prisma.TransactionClient;
const zero = new Prisma.Decimal(0);
const conflict = () =>
  new ApiError(409, "The drawer changed. Refresh and review the latest shift before continuing.");

async function totals(tx: Tx, shift: Pick<CashShift, "id" | "openingFloat">) {
  const rows = await tx.cashMovement.groupBy({
    by: ["kind"],
    where: { shiftId: shift.id },
    _sum: { amount: true },
  });
  const sums = { CASH: zero, PROMPTPAY: zero, CASH_IN: zero, CASH_OUT: zero, CASH_REFUND: zero };
  for (const row of rows) sums[row.kind] = row._sum.amount ?? zero;
  const expectedCash = shift.openingFloat
    .plus(sums.CASH)
    .plus(sums.CASH_IN)
    .minus(sums.CASH_OUT)
    .minus(sums.CASH_REFUND);
  return { ...sums, expectedCash };
}

// The payment service already holds the shop lock. A whole payment group is one entry,
// using the amount retained after change. Unstaffed / unshifted checkouts still work.
export async function recordShiftPayment(
  tx: Tx,
  entry: {
    paymentId: string;
    kind: "CASH" | "PROMPTPAY" | "CASH_REFUND";
    amount: Prisma.Decimal;
    actorId: string | null;
    createdAt: Date;
  },
) {
  const shift = await tx.cashShift.findUnique({
    where: { activeSlot },
    select: { id: true, revision: true, openingFloat: true },
  });
  if (!shift) return;
  if (entry.kind === "CASH_REFUND" && (await totals(tx, shift)).expectedCash.lt(entry.amount))
    throw new ApiError(409, "The payout exceeds the expected cash in the drawer.");
  await tx.cashMovement.create({
    data: {
      ...entry,
      shiftId: shift.id,
      position: shift.revision + 1,
      ...(entry.kind === "CASH_REFUND" && {
        paymentId: null,
        requestId: entry.paymentId,
        reason: "Split refund " + entry.paymentId,
      }),
    },
  });
  await tx.cashShift.update({ where: { id: shift.id }, data: { revision: { increment: 1 } } });
}

export async function openShift(input: z.infer<typeof openSchema>, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const previous = await tx.cashShift.findUnique({ where: { openRequest: input.requestId } });
    if (previous) {
      if (previous.openedBy !== actorId || !previous.openingFloat.equals(input.openingFloat))
        throw conflict();
      return { id: previous.id };
    }
    if (await tx.cashShift.findUnique({ where: { activeSlot } })) throw conflict();
    const shift = await tx.cashShift.create({
      data: {
        activeSlot,
        openingFloat: input.openingFloat,
        openRequest: input.requestId,
        openedBy: actorId,
        openedAt: new Date(),
      },
    });
    await recordAuditEvent(tx, actorId, shift.id, {
      entityType: "CashShift",
      action: "OPENED",
      details: { amount: shift.openingFloat.toFixed(2), revision: 0 },
    });
    return { id: shift.id };
  });
}

export async function postMovement(
  id: string,
  input: z.infer<typeof movementSchema>,
  actorId: string,
) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const previous = await tx.cashMovement.findUnique({ where: { requestId: input.requestId } });
    if (previous) {
      if (
        previous.shiftId !== id ||
        previous.actorId !== actorId ||
        previous.kind !== input.kind ||
        previous.reason !== input.reason ||
        !previous.amount.equals(input.amount) ||
        previous.position !== input.revision + 1
      )
        throw conflict();
      return { id: previous.id };
    }
    const shift = await tx.cashShift.findUnique({ where: { id } });
    if (!shift || shift.closedAt || shift.revision !== input.revision) throw conflict();
    if (input.kind !== "CASH_IN" && (await totals(tx, shift)).expectedCash.lt(input.amount))
      throw new ApiError(400, "The payout exceeds the expected cash in the drawer.");
    const position = shift.revision + 1;
    const entry = await tx.cashMovement.create({
      data: {
        shiftId: id,
        actorId,
        position,
        createdAt: new Date(),
        kind: input.kind,
        reason: input.reason,
        requestId: input.requestId,
        amount: input.amount,
      },
    });
    await tx.cashShift.update({ where: { id }, data: { revision: position } });
    await recordAuditEvent(tx, actorId, id, {
      entityType: "CashShift",
      action: input.kind,
      details: { amount: entry.amount.toFixed(2), revision: position },
    });
    return { id: entry.id };
  });
}

export async function closeShift(id: string, input: z.infer<typeof closeSchema>, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const shift = await tx.cashShift.findUnique({ where: { id } });
    if (!shift || shift.revision !== input.revision) throw conflict();
    if (shift.closedAt) {
      if (shift.closedBy !== actorId || !shift.countedCash?.equals(input.countedCash))
        throw conflict();
      return { id };
    }
    const { expectedCash } = await totals(tx, shift);
    await tx.cashShift.update({
      where: { id },
      data: {
        activeSlot: null,
        closedBy: actorId,
        closedAt: new Date(),
        expectedCash,
        countedCash: input.countedCash,
      },
    });
    await recordAuditEvent(tx, actorId, id, {
      entityType: "CashShift",
      action: "CLOSED",
      details: {
        amount: input.countedCash.toFixed(2),
        expected: expectedCash.toFixed(2),
        revision: shift.revision,
      },
    });
    return { id };
  });
}

const pageSize = 20;
export function drawerView(query: z.infer<typeof shiftQuery>) {
  return prisma.$transaction(
    async (tx) => {
      const current = await tx.cashShift.findUnique({ where: { activeSlot } });
      const shift = query.shiftId
        ? await tx.cashShift.findUnique({ where: { id: query.shiftId } })
        : current;
      if (query.shiftId && !shift) throw new ApiError(404, "Shift not found");
      const history = await tx.cashShift.findMany({
        where: { closedAt: { not: null } },
        orderBy: [{ closedAt: "desc" }, { id: "desc" }],
        ...(query.historyCursor ? { skip: 1, cursor: { id: query.historyCursor } } : {}),
        take: pageSize + 1,
      });
      const movements = shift
        ? await tx.cashMovement.findMany({
            where: {
              shiftId: shift.id,
              ...(query.before ? { position: { lt: query.before } } : {}),
            },
            orderBy: { position: "desc" },
            take: pageSize + 1,
          })
        : [];
      const ids = [...history, ...(shift ? [shift] : [])]
        .flatMap((item) => [item.openedBy, item.closedBy])
        .concat(movements.map((entry) => entry.actorId))
        .filter((id): id is string => id !== null);
      const users = await tx.user.findMany({
        where: { id: { in: [...new Set(ids)] } },
        select: { id: true, name: true },
      });
      const names = new Map(users.map((user) => [user.id, user.name]));
      const actor = (id: string | null) => (id ? (names.get(id) ?? "Former staff") : "System");
      const summary = (row: CashShift) => ({
        id: row.id,
        revision: row.revision,
        openedAt: row.openedAt,
        openedBy: actor(row.openedBy),
        closedAt: row.closedAt,
        closedBy: row.closedBy ? actor(row.closedBy) : null,
        openingFloat: Number(row.openingFloat),
        countedCash: row.countedCash?.toNumber() ?? null,
        expectedCash: row.expectedCash?.toNumber() ?? null,
        variance:
          row.countedCash && row.expectedCash
            ? row.countedCash.minus(row.expectedCash).toNumber()
            : null,
      });
      const amounts = shift ? await totals(tx, shift) : null;
      return {
        timeZone: env.SHOP_TIME_ZONE,
        activeId: current?.id ?? null,
        shift:
          shift && amounts
            ? {
                ...summary(shift),
                expectedCash: (shift.expectedCash ?? amounts.expectedCash).toNumber(),
                cashSales: amounts.CASH.toNumber(),
                promptPay: amounts.PROMPTPAY.toNumber(),
                cashIn: amounts.CASH_IN.toNumber(),
                cashOut: amounts.CASH_OUT.toNumber(),
                cashRefunds: amounts.CASH_REFUND.toNumber(),
              }
            : null,
        movements: movements.slice(0, pageSize).map((entry) => ({
          id: entry.id,
          position: entry.position,
          actor: actor(entry.actorId),
          amount: Number(entry.amount),
          kind: entry.kind,
          reason: entry.reason,
          paymentId: entry.paymentId,
          createdAt: entry.createdAt,
        })),
        nextBefore: movements.length > pageSize ? movements[pageSize - 1]!.position : null,
        history: history.slice(0, pageSize).map(summary),
        nextHistory: history.length > pageSize ? history[pageSize - 1]!.id : null,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
