import { readFile, unlink } from "node:fs/promises";
import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { uploadCatalogImages } from "../middleware/upload.middleware";
import { applyBulk, previewBulk } from "../services/catalogBulk.service";
import { notifyStockChange } from "../services/productStock.service";
import { ApiError } from "../utils/errors";
import { successResponse } from "../utils/response";
import { bulkInput, bulkCommit, type BulkInput } from "../validators/catalogBulk";

const router = Router();
router.use(requireAuth, requireAdmin, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.post("/preview", async (req, res) => {
  const result = await previewBulk(bulkInput.parse(req.body), req.user!.id);
  successResponse(res, "Catalog preview", result);
});

function readPayload(value: unknown) {
  if (typeof value !== "string") throw new ApiError(400, "Missing catalog review.");
  try {
    return JSON.parse(value);
  } catch {
    throw new ApiError(400, "Invalid catalog review.");
  }
}

// Match the reviewed SKU order. Stored filenames are server-generated and never
// taken from a URL supplied by the client.
async function checkImages(action: BulkInput["action"], files: Express.Multer.File[]) {
  const names = action.kind === "images" ? action.names : [];
  if (files.length !== names.length) throw new ApiError(400, "Include every reviewed photo once.");
  for (const [index, file] of files.entries()) {
    if (names[index] !== file.originalname)
      throw new ApiError(400, "Photo order or name changed. Preview again.");
    const data = await readFile(file.path);
    const type = file.mimetype;
    const valid =
      (type === "image/png" && data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") ||
      ((type === "image/jpeg" || type === "image/jpg") &&
        data.subarray(0, 3).toString("hex") === "ffd8ff") ||
      (type === "image/webp" &&
        data.toString("ascii", 0, 4) === "RIFF" &&
        data.toString("ascii", 8, 12) === "WEBP");
    if (!valid) throw new ApiError(400, "Invalid image format for " + file.originalname + ".");
  }
}

router.post("/apply", uploadCatalogImages, async (req, res) => {
  const files = Array.isArray(req.files) ? req.files : [];
  let retained = false;
  try {
    const body = bulkCommit.parse(
      req.is("multipart/form-data") ? readPayload(req.body.review) : req.body,
    );
    await checkImages(body.input.action, files);
    const result = await applyBulk(
      body,
      req.user!.id,
      files.map((f) => "/uploads/images/" + f.filename),
    );
    retained = !result.duplicate;
    if (retained) await notifyStockChange();
    successResponse(res, result.duplicate ? "Already applied" : "Catalog updated", result);
  } finally {
    // Only this request's uploads can be discarded. Old photos may be shared.
    if (!retained) await Promise.allSettled(files.map((f) => unlink(f.path)));
  }
});
export default router;
