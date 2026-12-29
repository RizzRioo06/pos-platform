import { Router } from "express";
import { requireAuth, requireAdmin } from "../middleware/auth.middleware";
import { successResponse } from "../utils/response";
import { catalogCsvFormat, previewInput, commitInput } from "../validators/catalogCsv";
import { previewCatalog, importCatalog } from "../services/catalogCsv.service";

const router = Router();
router.use(requireAuth, requireAdmin, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.get("/", (_req, res) => {
  successResponse(res, "CSV template", catalogCsvFormat);
});
router.post("/preview", async (req, res) => {
  successResponse(
    res,
    "Import preview",
    await previewCatalog(previewInput.parse(req.body), req.user!.id),
  );
});
router.post("/import", async (req, res) => {
  const result = await importCatalog(commitInput.parse(req.body), req.user!.id);
  successResponse(
    res,
    result.duplicate ? "Already imported" : "Catalog imported",
    result,
    result.duplicate ? 200 : 201,
  );
});
export default router;
