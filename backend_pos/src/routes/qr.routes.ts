import { Router } from "express";
import * as qrController from "../controllers/qr.controller";

const router = Router();

router.get("/table/:tableId", qrController.getTableQr);
router.get("/shop", qrController.getShopQr);
router.get("/delivery", qrController.getDeliveryQr);

export default router;
