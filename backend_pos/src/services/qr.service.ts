import QRCode from "qrcode";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";

const TABLE_PATH = "/waiter";
const DELIVERY_PATH = "/delivery";

const buildTableUrl = (baseUrl: string, tableId: string): string => {
  const url = new URL(TABLE_PATH, baseUrl);
  url.searchParams.set("tableId", tableId);
  return url.toString();
};

const buildShopUrl = (baseUrl: string): string => {
  const url = new URL(TABLE_PATH, baseUrl);
  return url.toString();
};

const buildDeliveryUrl = (baseUrl: string): string => {
  const url = new URL(DELIVERY_PATH, baseUrl);
  return url.toString();
};

const escapeXml = (value: string): string =>
  value.replace(/[<>&'"]/g, (character) => {
    const entities: Record<string, string> = {
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      "'": "&apos;",
      '"': "&quot;",
    };
    return entities[character] ?? character;
  });

const createLabeledQrSvg = async (url: string, title: string, subtitle: string): Promise<Buffer> => {
  const qrSvg = await QRCode.toString(url, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 2,
  });
  const viewBox = qrSvg.match(/viewBox="([^"]+)"/)?.[1] ?? "0 0 41 41";
  const qrContent = qrSvg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="420" height="500" viewBox="0 0 420 500">
  <rect width="420" height="500" rx="20" fill="#ffffff"/>
  <text x="210" y="45" text-anchor="middle" font-family="Arial, sans-serif" font-size="18" font-weight="700" fill="#111827">AHNYAR HOUSE</text>
  <text x="210" y="78" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" font-weight="700" fill="#111827">${escapeXml(title)}</text>
  <svg x="40" y="100" width="340" height="340" viewBox="${viewBox}" shape-rendering="crispEdges">
    ${qrContent}
  </svg>
  <text x="210" y="470" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" fill="#4b5563">${escapeXml(subtitle)}</text>
</svg>`;

  return Buffer.from(svg);
};

export const getTableQrImage = async (tableId: string, baseUrl: string) => {
  if (!tableId) {
    throw new ApiError(400, "tableId is required");
  }

  const table = await prisma.table.findUnique({
    where: { id: tableId },
  });

  if (!table) {
    throw new ApiError(404, "Table not found");
  }

  const url = buildTableUrl(baseUrl, table.id);
  return createLabeledQrSvg(url, table.name, ".");
};

export const getShopQrPng = async (baseUrl: string) => {
  const url = buildShopUrl(baseUrl);
  return QRCode.toBuffer(url, { type: "png" });
};

export const getDeliveryQrPng = async (baseUrl: string) => {
  const url = buildDeliveryUrl(baseUrl);
  return QRCode.toBuffer(url, { type: "png" });
};
