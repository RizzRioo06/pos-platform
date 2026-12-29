import { randomUUID } from "node:crypto";
import { maxCatalogImages } from "../validators/catalogBulk";
import multer from "multer";
import path from "path";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import { ensureDir, getExtensionForMime, sanitizeBaseName } from "../utils/file";

const adminUploadDir = path.join(env.UPLOAD_DIR, "menu/admin");
const imageUploadDir = path.join(env.UPLOAD_DIR, "images");

const createImageUploader = (uploadDir: string, bulk = false) => {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDir(uploadDir);
      cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
      const ext = getExtensionForMime(file.mimetype);
      if (!ext) {
        cb(new ApiError(400, "Unsupported file type"), "");
        return;
      }

      const safeBase = sanitizeBaseName(file.originalname) || "image";
      const filename = bulk ? randomUUID() + ext : `${Date.now()}-${safeBase}${ext}`;
      cb(null, filename);
    },
  });

  const fileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
    const ext = getExtensionForMime(file.mimetype);
    if (!ext) {
      cb(new ApiError(400, "Unsupported file type"));
      return;
    }
    cb(null, true);
  };

  return multer({
    storage,
    fileFilter,
    limits: {
      fileSize: 5 * 1024 * 1024,
      ...(bulk ? { fields: 1, files: maxCatalogImages, fieldSize: 128 * 1024 } : {}),
    },
  });
};

export const uploadCatalogImages = createImageUploader(imageUploadDir, true).array(
  "images",
  maxCatalogImages,
);
export const uploadMenuImage = createImageUploader(adminUploadDir).single("image");
export const uploadImage = createImageUploader(imageUploadDir).single("image");
