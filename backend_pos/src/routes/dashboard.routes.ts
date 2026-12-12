import { Router } from "express";
import * as dashboardController from "../controllers/dashboard.controller";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.get("/summary", requireAuth, requireAdmin, dashboardController.getSummary);
router.get("/recent-orders", requireAuth, requireAdmin, dashboardController.getRecentOrders);
router.get("/statistics", requireAuth, requireAdmin, dashboardController.getStatistics);

export default router;
