import { Router } from "express";
import * as menuController from "../controllers/menu.controller";
import * as addonController from "../controllers/addon.controller";
import * as modifierController from "../controllers/modifier.controller";
import { validate } from "../middleware/validate.middleware";
import {
  createMenuSchema,
  stockReceiptParams,
  stockReceiptSchema,
  updateAvailabilitySchema,
  updateMenuSchema,
  updateMenuStockSchema,
} from "../validators/menu.validator";
import { assignAddOnsSchema } from "../validators/addon.validator";
import { assignModifierGroupsSchema } from "../validators/modifier.validator";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { uploadMenuImage } from "../middleware/upload.middleware";

const router = Router();

router.get("/", menuController.listMenu);
router.get("/admin", requireAuth, requireAdmin, menuController.listMenuAdmin);
router.get("/category/:categoryId", menuController.listMenuByCategory);
router.get("/:id/details", requireAuth, requireAdmin, menuController.getMenuDetails);
router.get("/:id", menuController.getMenuById);
router.post(
  "/",
  requireAuth,
  requireAdmin,
  uploadMenuImage,
  validate({ body: createMenuSchema }),
  menuController.createMenu,
);
router.patch(
  "/:id",
  requireAuth,
  requireAdmin,
  uploadMenuImage,
  validate({ body: updateMenuSchema }),
  menuController.updateMenu,
);
router.delete("/:id", requireAuth, requireAdmin, menuController.deleteMenu);
router.patch(
  "/:id/availability",
  requireAuth,
  requireAdmin,
  validate({ body: updateAvailabilitySchema }),
  menuController.updateAvailability,
);
router.patch(
  "/:id/stock",
  requireAuth,
  requireAdmin,
  validate({ body: updateMenuStockSchema }),
  menuController.updateMenuStock,
);
router.post(
  "/:id/receipts",
  requireAuth,
  requireAdmin,
  validate({ params: stockReceiptParams, body: stockReceiptSchema }),
  menuController.receiveStock,
);
router.patch("/:id/restock", requireAuth, requireAdmin, menuController.restockMenu);

// Menu item add-ons assignment
router.get("/:menuId/addons", addonController.getMenuItemAddOns);
router.put(
  "/:menuId/addons",
  requireAuth,
  requireAdmin,
  validate({ body: assignAddOnsSchema }),
  addonController.assignAddOnsToMenuItem,
);

// Menu item modifiers assignment
router.get("/:menuId/modifiers", modifierController.getMenuItemModifiers);
router.put(
  "/:menuId/modifiers",
  requireAuth,
  requireAdmin,
  validate({ body: assignModifierGroupsSchema }),
  modifierController.assignModifierGroupsToMenuItem,
);

export default router;
