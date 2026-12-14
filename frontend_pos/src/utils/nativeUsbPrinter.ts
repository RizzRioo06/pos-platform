import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeUsbDevice {
  deviceName: string;
  name: string;
  productId: number;
  vendorId: number;
}

interface NativeUsbPrinterPlugin {
  findDevices: () => Promise<{ devices: NativeUsbDevice[] }>;
  selectDevice: (device: NativeUsbDevice) => Promise<NativeUsbDevice>;
  getSelectedDevice: () => Promise<NativeUsbDevice & { selected: boolean }>;
  print: (options: { base64: string }) => Promise<{ printed: boolean }>;
}

const NativeUsbPrinter = registerPlugin<NativeUsbPrinterPlugin>("NativeUsbPrinter");

export const isNativeUsbPrinterAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

export const findNativeUsbPrinters = async () => {
  const result = await NativeUsbPrinter.findDevices();
  return result.devices;
};

export const selectNativeUsbPrinter = (device: NativeUsbDevice) =>
  NativeUsbPrinter.selectDevice(device);

export const getSelectedNativeUsbPrinter = () => NativeUsbPrinter.getSelectedDevice();

export const printNativeUsbBytes = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return NativeUsbPrinter.print({ base64: btoa(binary) });
};
