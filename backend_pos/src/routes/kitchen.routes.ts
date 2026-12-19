import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireAdmin } from "../middleware/auth.middleware";
import {
  changeKitchenMode,
  getKitchenBoard,
  getKitchenSettings,
  updateKitchenTicket,
} from "../services/kitchen.service";
import { successResponse } from "../utils/response";

const router = Router();
router.use(requireAuth, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.get("/board", async (_req, res, next) => {
  try {
    successResponse(res, "Kitchen board", await getKitchenBoard());
  } catch (error) {
    next(error);
  }
});
router.get("/settings", async (_req, res, next) => {
  try {
    successResponse(res, "Kitchen settings", await getKitchenSettings());
  } catch (error) {
    next(error);
  }
});
router.patch("/settings", requireAdmin, async (req, res, next) => {
  try {
    const input = z
      .object({
        mode: z.enum(["PRINT", "SCREEN"]),
        version: z.number().int().nonnegative(),
        transferPending: z.boolean().default(false),
      })
      .strict()
      .parse(req.body);
    successResponse(res, "Kitchen mode saved", await changeKitchenMode(input, req.user!.id));
  } catch (error) {
    next(error);
  }
});
router.patch("/tickets/:id", async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const input = z
      .object({
        version: z.number().int().nonnegative(),
        action: z.enum(["NEW", "PREPARING", "READY", "SERVED", "ACKNOWLEDGE"]),
      })
      .strict()
      .parse(req.body);
    successResponse(
      res,
      "Kitchen ticket updated",
      await updateKitchenTicket(id, input, req.user!.id),
    );
  } catch (error) {
    next(error);
  }
});
export default router;
