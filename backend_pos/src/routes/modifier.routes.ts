import { Router } from "express";
import * as modifierController from "../controllers/modifier.controller";
import { validate } from "../middleware/validate.middleware";
import {
  createModifierGroupSchema,
  updateModifierGroupSchema,
  createModifierOptionSchema,
  updateModifierOptionSchema,
  assignModifierGroupsSchema,
} from "../validators/modifier.validator";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

// Modifier Group endpoints
router.get("/", modifierController.listModifierGroups);
router.get("/menu/:menuId", modifierController.getMenuItemModifiers);
router.put(
  "/menu/:menuId",
  requireAuth,
  requireAdmin,
  validate({ body: assignModifierGroupsSchema }),
  modifierController.assignModifierGroupsToMenuItem,
);
router.get("/:id", modifierController.getModifierGroupById);
router.post(
  "/",
  requireAuth,
  requireAdmin,
  validate({ body: createModifierGroupSchema }),
  modifierController.createModifierGroup,
);
router.patch(
  "/:id",
  requireAuth,
  requireAdmin,
  validate({ body: updateModifierGroupSchema }),
  modifierController.updateModifierGroup,
);
router.delete("/:id", requireAuth, requireAdmin, modifierController.deleteModifierGroup);

// Modifier Option endpoints
router.post(
  "/:groupId/options",
  requireAuth,
  requireAdmin,
  validate({ body: createModifierOptionSchema }),
  modifierController.createModifierOption,
);
router.patch(
  "/options/:id",
  requireAuth,
  requireAdmin,
  validate({ body: updateModifierOptionSchema }),
  modifierController.updateModifierOption,
);
router.delete("/options/:id", requireAuth, requireAdmin, modifierController.deleteModifierOption);

export default router;
