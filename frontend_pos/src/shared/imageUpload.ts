const imageTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
export const IMAGE_ACCEPT = imageTypes.join(",");
const maxMegabytes = 5;
const maxBytes = maxMegabytes * 1024 * 1024;
export const IMAGE_GUIDANCE = "PNG, JPEG or WebP up to " + maxMegabytes + " MB.";
const longestSide = { logo: 640, cover: 1920, item: 1280 };
export type ImagePurpose = keyof typeof longestSide;

export function imageIssue(file: File) {
  if (!imageTypes.includes(file.type) || !file.size || file.size > maxBytes) {
    return "Choose a non-empty image. " + IMAGE_GUIDANCE;
  }
  return null;
}

export async function prepareImage(file: File, purpose: ImagePurpose): Promise<File> {
  const issue = imageIssue(file);
  if (issue) throw new Error(issue);
  // Preserve transparency and animation. Older WebViews can upload the original.
  if (
    (file.type !== "image/jpeg" && file.type !== "image/jpg") ||
    typeof createImageBitmap !== "function"
  )
    return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const scale = longestSide[purpose] / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const resized = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86),
    );
    if (!resized?.size || resized.type !== "image/jpeg" || resized.size >= file.size) return file;
    return new File([resized], file.name, { type: resized.type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
