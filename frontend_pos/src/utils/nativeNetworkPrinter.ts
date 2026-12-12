import { Capacitor, registerPlugin } from "@capacitor/core";

interface NativeNetworkPrinterPlugin {
  print: (options: { base64: string; ipAddress: string; port: number }) => Promise<{ printed: boolean }>;
}

const NativeNetworkPrinter = registerPlugin<NativeNetworkPrinterPlugin>("NativeNetworkPrinter");

export const isNativeNetworkPrinterAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

export const printNativeNetworkBytes = (
  bytes: Uint8Array,
  ipAddress: string,
  port: number,
) => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return NativeNetworkPrinter.print({
    base64: btoa(binary),
    ipAddress,
    port,
  });
};
