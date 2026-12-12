import { Router } from "express";
import * as addonController from "../controllers/addon.controller";
import { validate } from "../middleware/validate.middleware";
import {
  createAddonSchema,
  updateAddonSchema,
  assignAddOnsSchema,
} from "../validators/addon.validator";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

// Add-on management endpoints
router.get("/", addonController.listAddOns);
router.get("/menu/:menuId", addonController.getMenuItemAddOns);
router.put(
  "/menu/:menuId",
  requireAuth,
  requireAdmin,
  validate({ body: assignAddOnsSchema }),
  addonController.assignAddOnsToMenuItem,
);
router.get("/:id", addonController.getAddOnById);
router.post("/", requireAuth, requireAdmin, validate({ body: createAddonSchema }), addonController.createAddOn);
router.patch(
  "/:id",
  requireAuth,
  requireAdmin,
  validate({ body: updateAddonSchema }),
  addonController.updateAddOn,
);
router.delete("/:id", requireAuth, requireAdmin, addonController.deleteAddOn);

export default router;
