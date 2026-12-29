import { Router } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { successResponse } from "../utils/response";
import {
  openShift,
  postMovement,
  closeShift,
  drawerView,
  openSchema,
  movementSchema,
  closeSchema,
  shiftQuery,
} from "../services/cashShift.service";

const router = Router();
const id = z.string().uuid();
router.use(requireAuth, requireAdmin);
router.get("/", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  successResponse(res, "Cash drawer", await drawerView(shiftQuery.parse(req.query)));
});
router.post("/", async (req, res) => {
  successResponse(res, "Shift opened", await openShift(openSchema.parse(req.body), req.user!.id));
});
router.post("/:id/movements", async (req, res) => {
  successResponse(
    res,
    "Movement recorded",
    await postMovement(id.parse(req.params.id), movementSchema.parse(req.body), req.user!.id),
  );
});
router.post("/:id/close", async (req, res) => {
  successResponse(
    res,
    "Shift closed",
    await closeShift(id.parse(req.params.id), closeSchema.parse(req.body), req.user!.id),
  );
});
export default router;
