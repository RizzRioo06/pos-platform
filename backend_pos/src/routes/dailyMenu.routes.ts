import { Router } from "express";
import * as dailyMenuController from "../controllers/dailyMenu.controller";
import { validate } from "../middleware/validate.middleware";
import { createDailyItemSchema } from "../validators/dailyMenu.validator";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.post(
  "/",
  requireAuth,
  requireAdmin,
  validate({ body: createDailyItemSchema }),
  dailyMenuController.createDailyItem,
);

export default router;
