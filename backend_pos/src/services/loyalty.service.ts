import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { rewards, tiers, type Program, type LoyaltyCommand } from "../validators/loyalty.validator";
import { recordAuditEvent } from "./auditLog.service";
import { lockShopOrders } from "./orderLock";
import { appendEntries } from "./loyaltyLedger";

type Tx = Prisma.TransactionClient;
const stale = () =>
  new ApiError(409, "Loyalty details changed. Refresh and review the current rules and history.");
export async function readProgram(tx: Tx = prisma): Promise<Program> {
  const row = await tx.loyaltyProgram.findUnique({ where: { id: "shop" } });
  if (!row)
    return {
      version: 0,
      enabled: false,
      spendPerPoint: 10,
      tiers: [{ name: "Member", points: 0 }],
      rewards: [],
    };
  return {
    version: row.version,
    enabled: row.enabled,
    spendPerPoint: row.spendPerPoint.toNumber(),
    tiers: tiers.parse(row.tiers),
    rewards: rewards.parse(row.rewards),
  };
}

export function saveProgram(input: Program, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const { version, ...rules } = input;
    const current = await readProgram(tx);
    if (current.version !== version) throw stale();
    const data = { ...rules, version: version + 1 };
    await tx.loyaltyProgram.upsert({
      where: { id: "shop" },
      create: { id: "shop", ...data },
      update: data,
    });
    await recordAuditEvent(tx, actorId, "shop", {
      entityType: "Loyalty",
      action: "PROGRAM_UPDATED",
    });
    return data;
  });
}

async function totals(tx: Tx, customerId: string) {
  const sums = await tx.loyaltyEntry.groupBy({
    by: ["action"],
    where: { customerId },
    _sum: { points: true },
  });
  let balance = 0,
    earned = 0;
  for (const row of sums) {
    const delta = row._sum.points ?? 0;
    balance += delta;
    if (row.action !== "REDEEM" && row.action !== "UNDO") earned += delta;
  }
  return { balance, earned };
}

const pageSize = 15;
async function getMember(tx: Tx, customerId: string) {
  const profile = await tx.customerProfile.findUnique({
    where: { id: customerId },
    select: {
      version: true,
      isActive: true,
      membership: { select: { joinedAt: true, active: true, version: true } },
    },
  });
  if (!profile) throw new ApiError(404, "Customer not found.");
  return profile;
}

export function loyaltyHistory(customerId: string, before?: number) {
  return prisma.$transaction(
    async (tx) => {
      const program = await readProgram(tx);
      const { membership, isActive, version } = await getMember(tx, customerId);
      const profile = { profileVersion: version, profileActive: isActive };
      if (!membership) return { program, ...profile, member: null, entries: [], nextCursor: null };
      const { balance, earned } = await totals(tx, customerId);
      const tier = program.tiers.filter((t) => t.points <= earned).pop()!;
      const nextTier = program.tiers.find((t) => t.points > earned) ?? null;
      const rows = await tx.loyaltyEntry.findMany({
        where: { customerId, ...(before ? { id: { lt: before } } : {}) },
        orderBy: { id: "desc" },
        take: pageSize + 1,
        select: {
          id: true,
          action: true,
          points: true,
          reward: true,
          createdAt: true,
          reversedBy: { select: { id: true } },
          sale: { select: { order: { select: { orderNumber: true } } } },
        },
      });
      return {
        program,
        ...profile,
        member: { ...membership, balance, earned, tier, nextTier },
        entries: rows
          .slice(0, pageSize)
          .map(({ sale, reversedBy, ...row }) => ({
            ...row,
            orderNumber: sale?.order.orderNumber ?? null,
            reversed: !!reversedBy,
          })),
        nextCursor: rows.length > pageSize ? rows[pageSize - 1]!.id : null,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

export async function applyCommand(customerId: string, input: LoyaltyCommand, actorId: string) {
  await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const program = await readProgram(tx);
    const { membership: member, isActive, version } = await getMember(tx, customerId);
    if (
      input.programVersion !== program.version ||
      input.memberVersion !== (member?.version ?? 0) ||
      input.profileVersion !== version
    )
      throw stale();
    if (!isActive) throw new ApiError(409, "Restore this customer before changing membership.");
    if (!program.enabled && input.action !== "UNDO" && input.action !== "PAUSE")
      throw new ApiError(409, "The loyalty program is off.");
    const audit = (
      action: "ENROLLED" | "PAUSED" | "RESUMED" | "REDEEMED" | "REDEMPTION_REVERSED",
    ) => recordAuditEvent(tx, actorId, customerId, { entityType: "Loyalty", action });
    if (input.action === "ENROLL") {
      if (member) throw stale();
      await tx.loyaltyMember.create({ data: { customerId } });
      return audit("ENROLLED");
    }
    if (!member) throw stale();
    if (input.action === "PAUSE" || input.action === "RESUME") {
      const active = input.action === "RESUME";
      if (member.active === active) throw stale();
      await tx.loyaltyMember.update({
        where: { customerId },
        data: { active, version: { increment: 1 } },
      });
      return audit(active ? "RESUMED" : "PAUSED");
    }
    if (input.action === "UNDO") {
      const original = await tx.loyaltyEntry.findFirst({
        where: { id: input.entryId, customerId, action: "REDEEM", reversedBy: null },
      });
      if (!original) throw stale();
      await appendEntries(tx, [
        {
          customerId,
          actorId,
          action: "UNDO",
          reward: original.reward,
          points: -original.points,
          reversesId: original.id,
        },
      ]);
      return audit("REDEMPTION_REVERSED");
    }
    const reward = program.rewards.find((r) => r.name === input.reward);
    if (!member.active || !reward) throw stale();
    if ((await totals(tx, customerId)).balance < reward.points)
      throw new ApiError(409, "Insufficient points for this reward.");
    await appendEntries(tx, [
      { customerId, actorId, action: "REDEEM", reward: reward.name, points: -reward.points },
    ]);
    await audit("REDEEMED");
  });
  return loyaltyHistory(customerId);
}
