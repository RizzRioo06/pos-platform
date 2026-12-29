import path from "node:path";
import { Router } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { DEMO_OWNER, assertDemoTarget } from "../demo/target";
import { ApiError } from "../utils/errors";
import { successResponse } from "../utils/response";
import { invalidateRestaurantMenuCaches } from "../services/customerMenuCache.service";
import { emitMenuUpdated } from "../socket";
import {
  sampleImages,
  sampleChoices,
  addSampleCatalog,
  sampleCatalog,
} from "../../prisma/demo/samples";

export const demoCatalogRouter = Router();
demoCatalogRouter.get("/uploads/menu/samples/:image", (req, res) => {
  if (!sampleImages.has(req.params.image)) {
    res.sendStatus(404);
    return;
  }
  res.set("Cross-Origin-Resource-Policy", "cross-origin");
  res.sendFile(path.resolve("prisma/demo/assets", req.params.image));
});
const endpoint = "/api/v1/demo/catalogs";
demoCatalogRouter.get(endpoint, requireAuth, requireAdmin, (_req, res) => {
  successResponse(res, "Demo catalogs", sampleChoices);
});
demoCatalogRouter.post(endpoint, requireAuth, requireAdmin, async (req, res) => {
  assertDemoTarget(env);
  const { catalog } = z.strictObject({ catalog: sampleCatalog }).parse(req.body);
  const result = await prisma.$transaction(async (tx) => {
    const state = await tx.demoState.findUnique({ where: { id: "workspace" } });
    if (state?.owner !== DEMO_OWNER)
      throw new ApiError(403, "A verified demo workspace is required.");
    return addSampleCatalog(tx, catalog, req.user!.id);
  });
  await invalidateRestaurantMenuCaches();
  try {
    emitMenuUpdated();
  } catch {
    /* Refresh also reloads the catalog. */
  }
  successResponse(res, "Sample items added", result);
});
