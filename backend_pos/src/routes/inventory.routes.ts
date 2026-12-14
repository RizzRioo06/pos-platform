import { Router } from "express";
import * as inventoryController from "../controllers/inventory.controller";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.use(requireAuth, requireAdmin);

router.get("/", inventoryController.getInventory);
router.get("/low-stock", inventoryController.getLowStock);
router.get("/transactions", inventoryController.getTransactions);
router.get("/batches", inventoryController.getBatches);
router.get("/batch-usages", inventoryController.getBatchUsages);
router.get("/:id/transactions", inventoryController.getIngredientTransactions);
router.post("/restock", inventoryController.restockIngredient);
router.post("/use", inventoryController.useIngredient);
router.post("/waste", inventoryController.wasteIngredient);
router.get("/:id", inventoryController.getIngredientById);
router.post("/", inventoryController.createIngredient);
router.patch("/:id", inventoryController.updateIngredient);
router.patch("/:id/restore", inventoryController.restoreIngredient);
router.delete("/:id", inventoryController.deleteIngredient);

export default router;
