import { Router } from "express";
import * as expenseController from "../controllers/expense.controller";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.use(requireAuth, requireAdmin);

router.get("/", expenseController.getExpenses);
router.get("/date/:date", expenseController.getExpensesByDate);
router.post("/", expenseController.createExpense);
router.patch("/:id", expenseController.updateExpense);
router.patch("/:id/correct-restock", expenseController.correctInventoryExpense);
router.delete("/:id", expenseController.deleteExpense);

export default router;
