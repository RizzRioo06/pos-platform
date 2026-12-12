import { Router } from "express";
import * as dishAdjustmentController from "../controllers/dishAdjustment.controller";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.use(requireAuth, requireAdmin);

router.get("/", dishAdjustmentController.getDishAdjustments);
router.get("/today", dishAdjustmentController.getTodayDishAdjustments);
router.post("/", dishAdjustmentController.createDishAdjustment);
router.delete("/:id", dishAdjustmentController.deleteDishAdjustment);

export default router;