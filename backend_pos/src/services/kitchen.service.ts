import { DEFAULT_SHOP_PROFILE } from "../config/shopDefaults";
import { lockShopOrders } from "./orderLock";
import { Prisma, type KitchenTicketStatus } from "@prisma/client";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import { emitStaffEvent } from "../socket";

type Tx = Prisma.TransactionClient;
// The board, mode changes and setup review must agree on unfinished work.
export const outstandingKitchenTickets = {
  OR: [{ status: { in: ["NEW", "PREPARING", "READY"] } }, { cancellationPending: true }],
} satisfies Prisma.KitchenTicketWhereInput;
export const outstandingKitchenPrints = {
  printType: "KITCHEN",
  status: { notIn: ["PRINTED", "CANCELLED"] },
} satisfies Prisma.PrintJobWhereInput;
export const kitchenMode = async (db: Pick<Tx, "shopSettings">) =>
  (
    await db.shopSettings.findUnique({
      where: { id: DEFAULT_SHOP_PROFILE.id },
      select: { kitchenMode: true },
    })
  )?.kitchenMode ?? "PRINT";

export const notifyKitchen = () => {
  try {
    emitStaffEvent("kitchen-updated", {});
  } catch {
    /* Polling recovers missed signals. */
  }
};

// Deliberate projection: no prices, payment, address, telephone, or Wi-Fi data on the board.
const snapshotFor = (order: any, items: any[], isAdditional: boolean) => ({
  isAdditional,
  orderNumber: order.orderNumber,
  orderType: order.orderType,
  tableNumber: order.tableNumber ?? order.table?.name ?? null,
  orderNote: order.orderNote ?? null,
  isDemo: env.DEMO_MODE,
  items: items.map((item) => ({
    id: item.id,
    quantity: item.quantity,
    nameEn: item.manualName ?? item.menuItem?.nameEn ?? "Item",
    nameMy: item.menuItem?.nameMy ?? "",
    nameTh: item.menuItem?.nameTh ?? "",
    note: item.customerNote ?? null,
    addOns: (item.addOns ?? []).map((entry: any) => ({
      nameEn: entry.addOn?.nameEn ?? "",
      nameMy: entry.addOn?.nameMy ?? "",
      nameTh: entry.addOn?.nameTh ?? "",
    })),
    modifiers: (item.modifiers ?? []).map((entry: any) => ({
      nameEn: entry.modifierOption?.nameEn ?? "",
      nameMy: entry.modifierOption?.nameMy ?? "",
      nameTh: entry.modifierOption?.nameTh ?? "",
    })),
  })),
});

export const createScreenTicket = async (tx: Tx, order: any, sourceKey: string) => {
  const candidateIds = (order.items ?? [])
    .filter(
      (item: any) =>
        item.sendToKitchen !== false &&
        item.status !== "CANCELLED" &&
        (item.menuItemId || item.manualPrintToKitchen),
    )
    .map((item: any) => item.id as string);
  if (!candidateIds.length || order.status === "CANCELLED") return null;
  const assigned = await tx.kitchenTicketItem.findMany({
    where: { orderItemId: { in: candidateIds } },
    select: { orderItemId: true },
  });
  const used = new Set(assigned.map((item) => item.orderItemId));
  const items = order.items.filter(
    (item: any) => candidateIds.includes(item.id) && !used.has(item.id),
  );
  if (!items.length) return null;
  const isAdditional =
    sourceKey.includes(":item:") ||
    (await tx.kitchenTicket.count({ where: { orderId: order.id } })) > 0;
  return tx.kitchenTicket.create({
    data: {
      orderId: order.id,
      sourceKey,
      snapshot: snapshotFor(order, items, isAdditional),
      items: { create: items.map((item: any) => ({ orderItemId: item.id })) },
      events: { create: { version: 0, action: "NEW" } },
    },
  });
};

// The caller already holds its order row through the order mutation.
export const syncKitchenCancellation = async (tx: Tx, orderId: string) => {
  const tickets = await tx.kitchenTicket.findMany({
    where: { orderId },
    include: { items: { include: { orderItem: { select: { status: true } } } } },
    orderBy: { id: "asc" },
  });
  for (const ticket of tickets) {
    const cancelled = ticket.items.some((item) => item.orderItem.status === "CANCELLED");
    if (!cancelled) continue;
    // Only newly cancelled item IDs change the revision. Acknowledged changes stay acknowledged.
    const cancelledIds = ticket.items
      .filter((item) => item.orderItem.status === "CANCELLED")
      .map((item) => item.orderItemId)
      .sort();
    await tx.$queryRaw`SELECT id FROM "KitchenTicket" WHERE id = ${ticket.id}::uuid FOR UPDATE`;
    const current = await tx.kitchenTicket.findUniqueOrThrow({ where: { id: ticket.id } });
    const snapshot = current.snapshot as Record<string, Prisma.InputJsonValue>;
    if (JSON.stringify(snapshot.cancelledIds ?? []) === JSON.stringify(cancelledIds)) continue;
    const version = current.version + 1;
    await tx.kitchenTicket.update({
      where: { id: ticket.id },
      data: {
        version,
        cancellationPending: true,
        status: cancelledIds.length === ticket.items.length ? "CANCELLED" : current.status,
        snapshot: { ...snapshot, cancelledIds },
        events: { create: { version, action: "ITEMS_CANCELLED" } },
      },
    });
  }
};

const ticketInclude = { events: { orderBy: { version: "desc" as const }, take: 8 } };
export const getKitchenBoard = async () => {
  // A complete active set must never be silently truncated by a history limit.
  const [active, recent, settings] = await prisma.$transaction([
    prisma.kitchenTicket.findMany({
      where: outstandingKitchenTickets,
      include: ticketInclude,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    prisma.kitchenTicket.findMany({
      where: { status: { in: ["SERVED", "CANCELLED"] }, cancellationPending: false },
      include: ticketInclude,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 30,
    }),
    prisma.shopSettings.findUnique({
      where: { id: DEFAULT_SHOP_PROFILE.id },
      select: { kitchenMode: true, kitchenModeVersion: true },
    }),
  ]);
  return {
    active,
    recent,
    mode: settings?.kitchenMode ?? "PRINT",
    modeVersion: settings?.kitchenModeVersion ?? 0,
  };
};

const transitions: Record<KitchenTicketStatus, KitchenTicketStatus[]> = {
  NEW: ["PREPARING"],
  PREPARING: ["NEW", "READY"],
  READY: ["PREPARING", "SERVED"],
  SERVED: ["READY"],
  CANCELLED: [],
};
export const updateKitchenTicket = async (
  id: string,
  input: {
    version: number;
    action: "PREPARING" | "READY" | "SERVED" | "NEW" | "ACKNOWLEDGE";
  },
  actorId: string,
) => {
  const updated = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    if ((await kitchenMode(tx)) !== "SCREEN")
      throw new ApiError(409, "Enable kitchen screen mode before changing tickets.");
    // Same order -> ticket lock order as cancellation, so an acknowledged cancellation cannot be lost.
    const reference = await tx.kitchenTicket.findUnique({
      where: { id },
      select: { orderId: true },
    });
    if (!reference) throw new ApiError(404, "Kitchen ticket not found");
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${reference.orderId}::uuid FOR UPDATE`;
    const ticket = await tx.kitchenTicket.findUniqueOrThrow({ where: { id } });
    if (ticket.version !== input.version)
      throw new ApiError(409, "This ticket changed on another screen. Refresh before acting.");
    if (input.action === "ACKNOWLEDGE") {
      if (!ticket.cancellationPending)
        throw new ApiError(409, "There is no cancellation to acknowledge.");
    } else {
      if (ticket.cancellationPending)
        throw new ApiError(409, "Acknowledge the cancellation before continuing.");
      if (!transitions[ticket.status].includes(input.action))
        throw new ApiError(409, "This kitchen transition is no longer available.");
    }
    const version = ticket.version + 1;
    return tx.kitchenTicket.update({
      where: { id },
      data: {
        version,
        ...(input.action === "ACKNOWLEDGE"
          ? { cancellationPending: false }
          : { status: input.action }),
        events: { create: { version, action: input.action, actorId } },
      },
      include: ticketInclude,
    });
  });
  notifyKitchen();
  return updated;
};

export const getKitchenSettings = async () => {
  const [settings, pendingPrints, inFlightPrints, activeTickets] = await prisma.$transaction([
    prisma.shopSettings.findUnique({
      where: { id: DEFAULT_SHOP_PROFILE.id },
      select: { kitchenMode: true, kitchenModeVersion: true },
    }),
    prisma.printJob.count({
      where: { printType: "KITCHEN", status: { in: ["PENDING", "QUEUED", "RETRYING", "FAILED"] } },
    }),
    prisma.printJob.count({
      where: { printType: "KITCHEN", status: { in: ["DISPATCHED", "RECEIVED", "PRINTING"] } },
    }),
    prisma.kitchenTicket.count({
      where: outstandingKitchenTickets,
    }),
  ]);
  return {
    mode: settings?.kitchenMode ?? "PRINT",
    version: settings?.kitchenModeVersion ?? 0,
    pendingPrints,
    inFlightPrints,
    activeTickets,
  };
};

export const changeKitchenMode = async (
  input: { mode: "PRINT" | "SCREEN"; version: number; transferPending: boolean },
  actorId: string,
) => {
  await prisma.$transaction(
    async (tx) => {
      await lockShopOrders(tx);
      const current = await tx.shopSettings.findUnique({ where: { id: DEFAULT_SHOP_PROFILE.id } });
      if ((current?.kitchenModeVersion ?? 0) !== input.version)
        throw new ApiError(409, "Kitchen settings changed. Refresh and review again.");
      if ((current?.kitchenMode ?? "PRINT") === input.mode) return;
      if (input.mode === "PRINT") {
        if (
          await tx.kitchenTicket.count({
            where: outstandingKitchenTickets,
          })
        )
          throw new ApiError(
            409,
            "Finish kitchen tickets and acknowledge cancellations before returning to printed tickets.",
          );
      } else {
        const jobs = await tx.printJob.findMany({
          where: outstandingKitchenPrints,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        if (jobs.some((job) => ["DISPATCHED", "RECEIVED", "PRINTING"].includes(job.status)))
          throw new ApiError(
            409,
            "A printer has accepted kitchen tickets. Finish or resolve those jobs before switching.",
          );
        if (jobs.length && !input.transferPending)
          throw new ApiError(409, "Confirm transfer of pending paper tickets before switching.");
        // Only unattempted automatic jobs can safely become screen tickets. Reprints and failed/attempted
        // jobs require explicit operator resolution: paper may already have left a printer.
        if (
          jobs.some(
            (job) =>
              !["PENDING", "QUEUED"].includes(job.status) ||
              job.attemptCount > 0 ||
              job.claimedBy ||
              job.dispatchedAt ||
              job.receivedAt ||
              job.startedAt ||
              (job.payload as any)?.isReprint,
          )
        )
          throw new ApiError(
            409,
            "Resolve attempted prints and explicit reprints before switching; they may already be on paper.",
          );
        for (const job of jobs) {
          const payload = job.payload as any;
          const sourceIds = Array.isArray(payload?.items)
            ? payload.items
                .map((item: any) => item.id)
                .filter((id: unknown) => typeof id === "string")
            : [];
          const order = await tx.order.findUnique({
            where: { id: job.orderId },
            include: {
              table: true,
              items: {
                where: { id: { in: sourceIds } },
                include: {
                  menuItem: true,
                  addOns: { include: { addOn: true } },
                  modifiers: { include: { modifierOption: true } },
                },
              },
            },
          });
          if (!sourceIds.length && order?.status !== "CANCELLED")
            throw new ApiError(
              409,
              "A pending print has no item identifiers. Resolve it before switching.",
            );
          if (order) await createScreenTicket(tx, order, job.idempotencyKey);
          await tx.printJob.update({
            where: { id: job.id },
            data: {
              status: "CANCELLED",
              lastError: "Transferred to kitchen screen before dispatch",
            },
          });
        }
      }
      await tx.shopSettings.upsert({
        where: { id: DEFAULT_SHOP_PROFILE.id },
        create: { id: DEFAULT_SHOP_PROFILE.id, kitchenMode: input.mode, kitchenModeVersion: 1 },
        update: { kitchenMode: input.mode, kitchenModeVersion: { increment: 1 } },
      });
      console.info(JSON.stringify({ event: "kitchen_mode_changed", mode: input.mode, actorId }));
    },
    { timeout: 20000 },
  );
  notifyKitchen();
  return getKitchenSettings();
};
