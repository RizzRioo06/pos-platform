import fs from "fs";
import path from "path";

const allowedMimeTypes: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

export const getExtensionForMime = (mimeType: string): string | undefined => {
  return allowedMimeTypes[mimeType];
};

export const sanitizeBaseName = (originalName: string): string => {
  const base = path.parse(originalName).name;
  return base.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/-+/g, "-");
};

export const ensureDir = (dirPath: string): void => {
  fs.mkdirSync(dirPath, { recursive: true });
};

export const resolvePublicPath = (publicPath: string): string => {
  const trimmed = publicPath.replace(/^\/+/, "");
  return path.join(process.cwd(), "public", trimmed);
};

export const deleteFileIfExists = (filePath: string): void => {
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
};

export const isAdminUploadPath = (publicPath: string): boolean => {
  return publicPath.startsWith("/uploads/menu/admin/");
};
