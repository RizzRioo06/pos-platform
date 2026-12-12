import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeBluetoothDevice {
  address: string;
  name: string;
  type?: string;
}

interface NativeBluetoothPrinterPlugin {
  requestBluetoothPermissions: () => Promise<{ granted: boolean }>;
  findDevices: () => Promise<{ devices: NativeBluetoothDevice[] }>;
  selectDevice: (device: NativeBluetoothDevice) => Promise<NativeBluetoothDevice>;
  getSelectedDevice: () => Promise<NativeBluetoothDevice & { selected: boolean }>;
  clearSelectedDevice: () => Promise<{ cleared: boolean }>;
  print: (options: {
    base64: string;
    address?: string;
    chunkSize?: number;
    writeDelayMs?: number;
    timeoutMs?: number;
    requestMtu?: number;
  }) => Promise<{ printed: boolean }>;
  printSpp: (options: {
    base64: string;
    address?: string;
    chunkSize?: number;
    writeDelayMs?: number;
  }) => Promise<{ printed: boolean; transport?: string }>;
}

export interface NativeBluetoothTransferOptions {
  chunkSize?: number;
  writeDelayMs?: number;
  timeoutMs?: number;
  requestMtu?: number;
}

export interface NativeBluetoothSppTransferOptions {
  chunkSize?: number;
  writeDelayMs?: number;
}

const NativeBluetoothPrinter =
  registerPlugin<NativeBluetoothPrinterPlugin>("NativeBluetoothPrinter");

const getPluginErrorMessage = (error: unknown) => {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (error && typeof error === "object") {
    const candidate = error as { message?: unknown; error?: { message?: unknown } };
    if (typeof candidate.message === "string" && candidate.message.trim()) {
      return candidate.message;
    }
    if (typeof candidate.error?.message === "string" && candidate.error.message.trim()) {
      return candidate.error.message;
    }
  }

  return "Bluetooth printer request failed.";
};

export const isNativeBluetoothPrinterAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

export const requestNativeBluetoothPrinterPermissions = () =>
  NativeBluetoothPrinter.requestBluetoothPermissions();

export const getNativePairedBluetoothPrinters = async () => {
  const result = await NativeBluetoothPrinter.findDevices();
  return result.devices;
};

export const selectNativeBluetoothPrinter = (device: NativeBluetoothDevice) =>
  NativeBluetoothPrinter.selectDevice(device);

export const getSelectedNativeBluetoothPrinter = () => NativeBluetoothPrinter.getSelectedDevice();

export const clearSelectedNativeBluetoothPrinter = () =>
  NativeBluetoothPrinter.clearSelectedDevice();

const isDeliveryUnknown = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "PRINT_DELIVERY_UNKNOWN";

export const printNativeBluetoothBytes = (
  bytes: Uint8Array,
  address?: string,
  transferOptions?: NativeBluetoothTransferOptions,
) => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  const base64 = btoa(binary);
  if (transferOptions) {
    return NativeBluetoothPrinter.print({ base64, address, ...transferOptions }).catch(
      (error: unknown) => {
        throw new Error(getPluginErrorMessage(error));
      },
    );
  }

  return NativeBluetoothPrinter.print({
    base64,
    address,
    chunkSize: 180,
    writeDelayMs: 8,
    timeoutMs: 120000,
    requestMtu: 247,
  })
    .catch((error: unknown) => {
      if (isDeliveryUnknown(error)) throw error;
      return NativeBluetoothPrinter.print({
        base64,
        address,
        chunkSize: 100,
        writeDelayMs: 12,
        timeoutMs: 120000,
        requestMtu: 247,
      });
    })
    .catch((error: unknown) => {
      if (isDeliveryUnknown(error)) throw error;
      return NativeBluetoothPrinter.printSpp({
        base64,
        address,
        chunkSize: 128,
        writeDelayMs: 20,
      });
    })
    .catch((error: unknown) => {
      throw new Error(getPluginErrorMessage(error));
    });
};

export const printNativeBluetoothSppBytes = (
  bytes: Uint8Array,
  address?: string,
  transferOptions: NativeBluetoothSppTransferOptions = {},
) => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return NativeBluetoothPrinter.printSpp({
    base64: btoa(binary),
    address,
    ...transferOptions,
  }).catch((error: unknown) => {
    throw new Error(getPluginErrorMessage(error));
  });
};
