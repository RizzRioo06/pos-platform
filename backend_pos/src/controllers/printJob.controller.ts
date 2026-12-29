import { NextFunction, Request, Response } from "express";
import { successResponse } from "../utils/response";
import {
  acknowledgePrintJob,
  claimPrintJobs,
  createQueuedPrintJob,
  getIncompletePrintJobs,
  listAvailablePrintJobs,
} from "../services/printJob.service";
import {
  kitchenReprintPreviewSchema,
  kitchenReprintSchema,
  claimPrintJobsSchema,
  createPrintJobSchema,
  listPrintJobsQuerySchema,
  printJobAckSchema,
  printJobIdParamSchema,
} from "../validators/printJob.validator";
import {
  closeUnacceptedKitchenReprint,
  createKitchenReprint,
  getKitchenReprintIntent,
  previewKitchenReprint,
} from "../services/kitchenReprint.service";

export const handleCloseUnacceptedKitchenReprint = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const input = kitchenReprintSchema.parse(req.body);
    successResponse(
      res,
      "Reprint intent resolved without sending another ticket",
      await closeUnacceptedKitchenReprint(input, req.user!.id),
    );
  } catch (error) {
    next(error);
  }
};

export const handlePreviewKitchenReprint = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { orderIds } = kitchenReprintPreviewSchema.parse(req.body);
    successResponse(
      res,
      "Review kitchen reprint items",
      await previewKitchenReprint(orderIds, req.user!.id),
    );
  } catch (error) {
    next(error);
  }
};

export const handleGetKitchenReprintIntent = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = printJobIdParamSchema.parse({ id: req.params.intentId });
    successResponse(
      res,
      "Kitchen reprint intent status",
      await getKitchenReprintIntent(id, req.user!.id),
    );
  } catch (error) {
    next(error);
  }
};

export const handleCreateKitchenReprint = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const input = kitchenReprintSchema.parse(req.body);
    successResponse(
      res,
      "Kitchen reprint intent accepted",
      await createKitchenReprint(input, req.user!.id),
    );
  } catch (error) {
    console.info(
      JSON.stringify({
        event: "kitchen_reprint_rejected",
        requesterId: req.user?.id,
        deviceId:
          typeof req.body?.deviceId === "string" ? req.body.deviceId.slice(0, 100) : undefined,
        intentId:
          typeof req.body?.intentId === "string" ? req.body.intentId.slice(0, 100) : undefined,
        code: (error as { code?: string }).code ?? "INVALID_REQUEST",
      }),
    );
    next(error);
  }
};

export const handleListPrintJobs = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const query = listPrintJobsQuerySchema.parse(req.query);
    const jobs = await listAvailablePrintJobs(query);
    res.set("Cache-Control", "no-store");
    successResponse(res, "Print jobs fetched", jobs);
  } catch (error) {
    next(error as Error);
  }
};

export const handleListIncompletePrintJobs = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const query = listPrintJobsQuerySchema.parse(req.query);
    const jobs = await getIncompletePrintJobs(query);
    successResponse(res, "Incomplete print jobs fetched", jobs);
  } catch (error) {
    next(error as Error);
  }
};

export const handleClaimPrintJobs = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const payload = claimPrintJobsSchema.parse(req.body);
    const jobs = await claimPrintJobs(payload);
    successResponse(res, "Print jobs claimed", jobs);
  } catch (error) {
    next(error as Error);
  }
};

export const handleCreatePrintJob = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const payload = createPrintJobSchema.parse(req.body);
    const job = await createQueuedPrintJob({ ...payload, actorId: req.user!.id });
    successResponse(res, "Print job queued", job, 201);
  } catch (error) {
    next(error as Error);
  }
};

export const handleAcknowledgePrintJob = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { id } = printJobIdParamSchema.parse({ id: req.params.id });
    const payload = printJobAckSchema.parse(req.body);
    const job = await acknowledgePrintJob(id, payload);
    successResponse(res, "Print job acknowledged", job);
  } catch (error) {
    next(error as Error);
  }
};
