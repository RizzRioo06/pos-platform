import { Router } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import {
  applyCommand,
  loyaltyHistory,
  readProgram,
  saveProgram,
} from "../services/loyalty.service";
import { successResponse } from "../utils/response";
import { loyaltyCommand, programInput } from "../validators/loyalty.validator";

const router = Router();
const id = z.string().uuid();
const query = z.strictObject({
  before: z.coerce.number().int().positive().max(2147483647).optional(),
});
router.use(requireAuth, requireAdmin, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.get("/program", async (_req, res) => {
  successResponse(res, "Loyalty rules", await readProgram());
});
router.put("/program", async (req, res) => {
  successResponse(
    res,
    "Loyalty rules saved",
    await saveProgram(programInput.parse(req.body), req.user!.id),
  );
});
router.get("/members/:id", async (req, res) => {
  successResponse(
    res,
    "Loyalty history",
    await loyaltyHistory(id.parse(req.params.id), query.parse(req.query).before),
  );
});
router.post("/members/:id", async (req, res) => {
  successResponse(
    res,
    "Membership updated",
    await applyCommand(id.parse(req.params.id), loyaltyCommand.parse(req.body), req.user!.id),
  );
});
export default router;
