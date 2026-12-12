import { Router } from "express";
import * as categoryController from "../controllers/category.controller";
import { validate } from "../middleware/validate.middleware";
import { createCategorySchema, updateCategorySchema } from "../validators/category.validator";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.get("/", categoryController.listCategories);
router.post(
  "/",
  requireAuth,
  requireAdmin,
  validate({ body: createCategorySchema }),
  categoryController.createCategory,
);
router.patch(
  "/:id",
  requireAuth,
  requireAdmin,
  validate({ body: updateCategorySchema }),
  categoryController.updateCategory,
);
router.delete("/:id", requireAuth, requireAdmin, categoryController.deleteCategory);

export default router;
