import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { staffActivity } from "../services/staffActivity.service";
import { ApiError } from "../utils/errors";
import { successResponse } from "../utils/response";
import { staffActivityQuery } from "../validators/staffActivity.validator";

const router = Router();
router.get("/", requireAuth, requireAdmin, async (req, res) => {
  const query = staffActivityQuery.safeParse(req.query);
  if (!query.success) throw new ApiError(400, "Invalid activity filters");
  res.setHeader("Cache-Control", "private, no-store");
  successResponse(res, "Staff activity", await staffActivity(query.data));
});
export default router;
