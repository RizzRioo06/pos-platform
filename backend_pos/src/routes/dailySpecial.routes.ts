import { Router } from "express";
import * as dailySpecialController from "../controllers/dailySpecial.controller";
import { validate } from "../middleware/validate.middleware";
import { setDailySpecialSchema, dayOfWeekParamSchema } from "../validators/dailySpecial.validator";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

// CRITICAL: /today must be defined BEFORE /:dayOfWeek
router.get("/", dailySpecialController.listDailySpecials);
router.get("/today", dailySpecialController.getTodaySpecials);
router.get(
  "/:dayOfWeek",
  validate({ params: dayOfWeekParamSchema }),
  dailySpecialController.getItemsByDay,
);
router.post(
  "/:dayOfWeek",
  requireAuth,
  requireAdmin,
  validate({ params: dayOfWeekParamSchema, body: setDailySpecialSchema }),
  dailySpecialController.addItemToDay,
);
router.delete(
  "/:dayOfWeek",
  requireAuth,
  requireAdmin,
  validate({ params: dayOfWeekParamSchema, body: setDailySpecialSchema }),
  dailySpecialController.removeItemFromDay,
);

export default router;
