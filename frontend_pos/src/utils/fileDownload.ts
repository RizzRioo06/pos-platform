import { Capacitor, registerPlugin } from "@capacitor/core";

interface NativeFileDownloadPlugin {
  saveFile(options: {
    base64: string;
    fileName: string;
    mimeType: string;
  }): Promise<{ saved: boolean; uri?: string; fileName?: string }>;
}

const NativeFileDownload = registerPlugin<NativeFileDownloadPlugin>("NativeFileDownload");

const isAndroidNative = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

const triggerBrowserDownload = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

export const saveBlobAsFile = async (
  blob: Blob,
  fileName: string,
) => {
  const mimeType = blob.type || "application/octet-stream";

  if (isAndroidNative()) {
    const base64 = await blobToBase64(blob);
    await NativeFileDownload.saveFile({
      base64,
      fileName,
      mimeType,
    });
    return "saved" as const;
  }

  triggerBrowserDownload(blob, fileName);
  return "downloaded" as const;
};

export const convertSvgBlobToPngBlob = async (svgBlob: Blob) => {
  const svgText = await svgBlob.text();
  const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;

  const img = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Unable to render QR image."));
  });

  img.src = svgUrl;
  await loaded;

  const width = img.naturalWidth || 420;
  const height = img.naturalHeight || 500;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Unable to create QR image canvas.");
  }

  context.drawImage(img, 0, 0, width, height);

  const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!pngBlob) {
    throw new Error("Unable to convert QR image to PNG.");
  }

  return pngBlob;
};

const blobToBase64 = async (blob: Blob) => {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
};
