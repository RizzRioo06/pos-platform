import { Router } from "express";
import * as printerController from "../controllers/printer.controller";
import { requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.post("/network", requireAuth, printerController.handleNetworkPrint);

export default router;
