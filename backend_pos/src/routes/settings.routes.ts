import { Router } from "express";
import * as settingsController from "../controllers/settings.controller";
import { requireAuth, requireAdmin } from "../middleware/auth.middleware";

const router = Router();

router.get("/showcase", settingsController.handleGetShowcaseSettings);
router.patch(
  "/showcase",
  requireAuth,
  requireAdmin,
  settingsController.handleUpdateShowcaseSettings,
);
router.get("/shop", settingsController.handleGetShopSettings);
router.patch("/shop", requireAuth, requireAdmin, settingsController.handleUpdateShopSettings);

export default router;
