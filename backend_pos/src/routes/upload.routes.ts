import { Router } from "express";
import * as uploadController from "../controllers/upload.controller";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { uploadImage } from "../middleware/upload.middleware";

const router = Router();

router.post("/image", requireAuth, requireAdmin, uploadImage, uploadController.uploadImage);

export default router;
