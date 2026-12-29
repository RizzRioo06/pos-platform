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
router.get("/shop/admin", requireAuth, requireAdmin, settingsController.handleGetAdminShopSettings);
router.get("/shop/receipt", requireAuth, settingsController.handleGetReceiptProfile);
router.patch("/shop", requireAuth, requireAdmin, settingsController.handleUpdateShopSettings);

router.get("/setup", requireAuth, requireAdmin, settingsController.handleGetShopSetup);
router.get("/ordering", requireAuth, settingsController.handleGetOrderingSettings);
router.patch(
  "/ordering",
  requireAuth,
  requireAdmin,
  settingsController.handleUpdateOrderingSettings,
);
router.get("/delivery-fee", settingsController.handleGetDeliveryQuote);

export default router;
