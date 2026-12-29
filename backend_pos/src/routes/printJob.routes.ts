import { z } from "zod";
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
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

import {
  closeStalledReceipt,
  enqueueReceipt,
  receiptHistory,
  receiptRequest,
} from "../services/receipt.service";
import { notifyReceipt } from "../services/printJob.service";
import { printJobIdParamSchema } from "../validators/printJob.validator";
import { successResponse } from "../utils/response";

const router = Router();

router.get("/receipts/:id", requireAuth, async (req, res) => {
  const { id } = printJobIdParamSchema.parse(req.params);
  res.set("Cache-Control", "no-store");
  successResponse(res, "Receipt history", await receiptHistory(id, req.user!.role === "ADMIN"));
});
router.post("/receipts/:id/close-stalled", requireAuth, requireAdmin, async (req, res) => {
  const { id } = printJobIdParamSchema.parse(req.params);
  const { jobId } = z
    .strictObject({ jobId: z.string().uuid(), printerChecked: z.literal(true) })
    .parse(req.body);
  successResponse(
    res,
    "Stalled receipt closed",
    await closeStalledReceipt(id, jobId, req.user!.id),
  );
});
router.post("/receipts/:id", requireAuth, async (req, res) => {
  const { id } = printJobIdParamSchema.parse(req.params);
  const input = receiptRequest.parse(req.body);
  const admin = req.user!.role === "ADMIN";
  const job = await enqueueReceipt(id, req.user!.id, input, admin);
  notifyReceipt(job);
  successResponse(res, "Receipt request recorded", { id: job.id, status: job.status }, 201);
});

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
