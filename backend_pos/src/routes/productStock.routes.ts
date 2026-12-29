import { getReplenishment } from "../services/replenishment.service";
import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import {
  adjustProducts,
  adjustmentSchema,
  listMovements,
  listTrackedProducts,
  movementQuery,
} from "../services/productStock.service";
import { successResponse } from "../utils/response";

const router = Router();
router.use(requireAuth, requireAdmin);
router.get("/", async (_req, res) => {
  successResponse(res, "Tracked products", await listTrackedProducts());
});
router.get("/replenishment", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  successResponse(res, "Stock planning", await getReplenishment());
});
router.get("/movements", async (req, res) => {
  successResponse(res, "Stock movements", await listMovements(movementQuery.parse(req.query)));
});
router.post("/adjustments", async (req, res) => {
  const result = await adjustProducts(adjustmentSchema.parse(req.body), req.user!.id);
  successResponse(
    res,
    result.duplicate ? "Already recorded" : "Stock updated",
    result,
    result.duplicate ? 200 : 201,
  );
});
export default router;
