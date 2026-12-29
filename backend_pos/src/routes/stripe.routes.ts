import { Router, type Request, type Response, type NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type Stripe from "stripe";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { ApiError } from "../utils/errors";
import { successResponse } from "../utils/response";
import {
  beginCheckout,
  paymentView,
  reconcile,
  stripeClient,
  verify,
} from "../services/stripeCheckout.service";
import { checkStripePayment, listStripeReviews } from "../services/stripeReview.service";
import { applyRefund, requestRefund } from "../services/stripeRefund.service";

const uuid = z.string().uuid();
const money = z.number().int().positive().max(99999999);

async function processEvent(event: Stripe.Event) {
  if (await prisma.stripeWebhookEvent.findUnique({ where: { id: event.id } })) return;
  switch (event.type) {
    case "refund.created":
    case "refund.updated":
    case "refund.failed": {
      const r = event.data.object;
      if (typeof r.payment_intent !== "string") return;
      const client = stripeClient();
      const saved = await prisma.stripePayment.findUnique({
        where: { intentId: r.payment_intent },
      });
      if (!saved?.paidAt) {
        // A dashboard refund can race the first payment notification.
        const intent = await client.paymentIntents.retrieve(r.payment_intent);
        const key = uuid.safeParse(intent.metadata.paymentId);
        if (!key.success) return;
        const p = await prisma.stripePayment.findUnique({ where: { id: key.data } });
        if (!p) return;
        verify(!intent.livemode && p.orderId === intent.metadata.orderId && p.sessionId);
        await reconcile({ ...p, intentId: intent.id });
      }
      const current = await client.refunds.retrieve(r.id);
      verify(
        current.id === r.id &&
          current.amount === r.amount &&
          current.currency === r.currency &&
          current.payment_intent === r.payment_intent,
      );
      await applyRefund(current, event);
      return;
    }
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired":
    case "payment_intent.payment_failed":
    case "payment_intent.processing":
    case "payment_intent.succeeded": {
      const item = event.data.object;
      const key = uuid.safeParse(item.metadata?.paymentId);
      if (!key.success) return;
      const payment = await prisma.stripePayment.findUnique({ where: { id: key.data } });
      if (!payment) return;
      verify(
        item.metadata?.orderId === payment.orderId &&
          item.currency === payment.currency &&
          !item.livemode,
      );
      if (item.object === "checkout.session") {
        verify(
          item.amount_total === payment.amount &&
            item.client_reference_id === payment.orderId &&
            (!payment.sessionId || payment.sessionId === item.id),
        );
        await reconcile({ ...payment, sessionId: item.id }, event);
      } else {
        verify(
          item.amount === payment.amount && (!payment.intentId || payment.intentId === item.id),
        );
        if (!payment.sessionId) throw new ApiError(409, "Awaiting session.");
        await reconcile({ ...payment, intentId: item.id }, event);
      }
    }
  }
}

export async function stripeWebhook(req: Request, res: Response) {
  if (!env.stripe) return res.sendStatus(404);
  let event: Stripe.Event;
  try {
    event = stripeClient().webhooks.constructEvent(
      req.body,
      req.header("stripe-signature") ?? "",
      env.stripe.webhook,
    );
    if (event.livemode) return res.sendStatus(400);
  } catch {
    return res.sendStatus(400);
  }
  try {
    await processEvent(event);
    return res.sendStatus(200);
  } catch {
    // Never log request bodies, secrets, card errors or provider responses.
    console.warn("Sandbox webhook reconciliation failed", event.id, event.type);
    return res.sendStatus(500);
  }
}

const router = Router();
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.use(rateLimit({ windowMs: 60000, max: 180, standardHeaders: true, legacyHeaders: false }));

// Shared table order IDs are public. Only the tab holding the original random submission
// key can start/resume/cancel Checkout. This key is never sent in a URL or order response.
async function owner(req: Request, _res: Response, next: NextFunction) {
  stripeClient();
  const id = uuid.parse(req.params.id);
  const key = z.uuidv4().safeParse(req.header("X-Order-Key"));
  if (
    !key.success ||
    !(await prisma.orderIdempotencyKey.findFirst({
      where: { orderId: id, key: key.data, status: "COMPLETED" },
      select: { id: true },
    }))
  )
    throw new ApiError(403, "Use the original ordering tab.");
  next();
}
const view = async (req: Request, res: Response) => {
  successResponse(
    res,
    "Sandbox payment",
    await paymentView(uuid.parse(req.params.id), Boolean(req.user)),
  );
};
router.get("/orders/:id", owner, view);
router.post("/orders/:id/checkout", owner, async (req, res) => {
  const { expectedAmount } = z.strictObject({ expectedAmount: money }).parse(req.body);
  successResponse(res, "Checkout", await beginCheckout(uuid.parse(req.params.id), expectedAmount));
});
const sync = async (req: Request, res: Response) => {
  const id = uuid.parse(req.params.id);
  const { attemptId, cancel } = z
    .strictObject({ attemptId: uuid, cancel: z.boolean() })
    .parse(req.body);
  const p = await prisma.stripePayment.findUnique({ where: { activeOrderId: id } });
  if (p && p.id === attemptId) await reconcile(p, undefined, cancel);
  await view(req, res);
};
router.post("/orders/:id/sync", owner, sync);
router.get("/admin/review", requireAuth, requireAdmin, async (req, res) => {
  const input = z
    .strictObject({
      filter: z.enum(["unresolved", "refunds", "all"]).default("unresolved"),
      search: z.string().trim().max(255).default(""),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    })
    .parse(req.query);
  successResponse(res, "Stripe Sandbox review", await listStripeReviews(input));
});
router.post("/admin/:id/check", requireAuth, requireAdmin, async (req, res) => {
  const { attemptId } = z.strictObject({ attemptId: uuid }).parse(req.body);
  await checkStripePayment(uuid.parse(req.params.id), attemptId);
  await view(req, res);
});
router.get("/admin/:id", requireAuth, requireAdmin, view);
router.post("/admin/:id/sync", requireAuth, requireAdmin, sync);
router.post("/admin/:id/refunds", requireAuth, requireAdmin, async (req, res) => {
  const body = z
    .strictObject({ amount: money, expectedRemaining: money, requestId: uuid })
    .parse(req.body);
  await requestRefund(uuid.parse(req.params.id), req.user!.id, body);
  await view(req, res);
});
router.use((error: unknown, _req: Request, _res: Response, next: NextFunction) => {
  next(
    error instanceof ApiError || error instanceof z.ZodError
      ? error
      : new ApiError(503, "Unable to verify the sandbox payment. Refresh and try again."),
  );
});
export default router;
