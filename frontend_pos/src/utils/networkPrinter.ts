import { api } from "../api/client";
import { buildEscPosBytes } from "./bluetoothPrinter";
import {
  isNativeNetworkPrinterAvailable,
  printNativeNetworkBytes,
} from "./nativeNetworkPrinter";
import type { PrinterSettings } from "./printerSettings";

export { isNativeNetworkPrinterAvailable };

const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
};

export const printEscPosBytesViaNetwork = async (
  bytes: Uint8Array,
  settings: PrinterSettings,
) => {
  const ipAddress = settings.ipAddress.trim();
  const port = Number(settings.port) || 9100;

  if (!ipAddress) {
    throw new Error("Printer IP address is required for network printing.");
  }

  if (isNativeNetworkPrinterAvailable()) {
    await printNativeNetworkBytes(bytes, ipAddress, port);
    return;
  }

  await api.post("/api/v1/printer/network", {
    ipAddress,
    port,
    base64: toBase64(bytes),
  });
};

export const printEscPosViaNetwork = (text: string, settings: PrinterSettings) =>
  printEscPosBytesViaNetwork(buildEscPosBytes(text), settings);
