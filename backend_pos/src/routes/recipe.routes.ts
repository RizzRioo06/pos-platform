import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import * as recipeController from "../controllers/recipe.controller";

const router = Router();

router.use(requireAuth, requireAdmin);

router.post("/", recipeController.createRecipe);
router.get("/:menuId", recipeController.getRecipeByMenuId);
router.patch("/:menuId", recipeController.updateRecipe);
router.delete("/:menuId", recipeController.deleteRecipe);

export default router;
