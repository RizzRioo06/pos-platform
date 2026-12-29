import { Router } from "express";
import * as reportController from "../controllers/report.controller";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.use(requireAuth, requireAdmin);

router.get("/insights", reportController.getInsights);
router.get("/summary", reportController.getSummary);
router.get("/sales-trend", reportController.getSalesTrend);
router.get("/hourly-sales", reportController.getHourlySales);
router.get("/top-items", reportController.getTopItems);
router.get("/expenses-detail", reportController.getExpensesDetail);
router.get("/daily-sales-breakdown", reportController.getDailySalesBreakdown);
router.get("/daily-usage", reportController.getDailyUsage);
router.get("/ingredient-usage", reportController.getIngredientUsageSummary);
router.get("/staff-consumption", reportController.getStaffConsumption);

export default router;
