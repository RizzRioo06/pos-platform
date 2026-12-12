import { Router } from "express";
import {
  handleCloseUnacceptedKitchenReprint,
  handleCreateKitchenReprint,
  handleGetKitchenReprintIntent,
  handlePreviewKitchenReprint,
  handleAcknowledgePrintJob,
  handleClaimPrintJobs,
  handleCreatePrintJob,
  handleListIncompletePrintJobs,
  handleListPrintJobs,
} from "../controllers/printJob.controller";
import { requireAuth } from "../middleware/auth.middleware";

const router = Router();

router.post("/kitchen-reprints/preview", requireAuth, handlePreviewKitchenReprint);
router.post("/kitchen-reprints/close-unaccepted", requireAuth, handleCloseUnacceptedKitchenReprint);
router.post("/kitchen-reprints", requireAuth, handleCreateKitchenReprint);
router.get("/kitchen-reprints/:intentId", requireAuth, handleGetKitchenReprintIntent);

router.get("/", requireAuth, handleListPrintJobs);
router.get("/incomplete", requireAuth, handleListIncompletePrintJobs);
router.post("/", requireAuth, handleCreatePrintJob);
router.post("/claim", requireAuth, handleClaimPrintJobs);
router.patch("/:id/ack", requireAuth, handleAcknowledgePrintJob);

export default router;
