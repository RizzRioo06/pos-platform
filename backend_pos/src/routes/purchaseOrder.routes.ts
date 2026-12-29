import { Router } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { successResponse } from "../utils/response";
import {
  closePurchase,
  createPurchase,
  listPurchases,
  purchaseSchema,
  deliverySchema,
} from "../services/purchaseOrder.service";
import { receivePurchaseLine } from "../services/menu.service";

const router = Router();
const id = z.string().uuid();
router.use(requireAuth, requireAdmin);
router.get("/", async (req, res) => {
  successResponse(
    res,
    "Purchase orders",
    await listPurchases(id.optional().parse(req.query.cursor)),
  );
});
router.post("/", async (req, res) => {
  successResponse(
    res,
    "Purchase recorded",
    await createPurchase(purchaseSchema.parse(req.body), req.user!.id),
    201,
  );
});
router.post("/:id/close", async (req, res) => {
  const { expectedReceived } = z
    .strictObject({ expectedReceived: z.number().int().nonnegative() })
    .parse(req.body);
  successResponse(
    res,
    "Purchase closed",
    await closePurchase(id.parse(req.params.id), expectedReceived, req.user!.id),
  );
});
router.post("/lines/:id/receipts", async (req, res) => {
  const result = await receivePurchaseLine(
    { ...deliverySchema.parse(req.body), lineId: id.parse(req.params.id) },
    req.user!.id,
  );
  successResponse(
    res,
    result.duplicate ? "Already received" : "Stock received",
    result,
    result.duplicate ? 200 : 201,
  );
});
export default router;
