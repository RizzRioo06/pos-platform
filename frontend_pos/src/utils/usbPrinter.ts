import { buildEscPosBytes } from "./bluetoothPrinter";
import { isNativeUsbPrinterAvailable, printNativeUsbBytes } from "./nativeUsbPrinter";

interface UsbEndpoint {
  direction: "in" | "out";
  endpointNumber: number;
  type: "bulk" | "interrupt" | "isochronous";
}

interface UsbAlternate {
  endpoints: UsbEndpoint[];
}

interface UsbInterface {
  interfaceNumber: number;
  alternates: UsbAlternate[];
  claimed?: boolean;
}

interface UsbConfiguration {
  interfaces: UsbInterface[];
}

interface UsbDevice {
  productId: number;
  productName?: string;
  vendorId: number;
  configuration?: UsbConfiguration;
  configurations: UsbConfiguration[];
  close: () => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  open: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<unknown>;
}

interface WebUsb {
  getDevices: () => Promise<UsbDevice[]>;
  requestDevice: (options: { filters: Array<{ classCode?: number }> }) => Promise<UsbDevice>;
}

interface NavigatorWithUsb extends Navigator {
  usb?: WebUsb;
}

export const getWebUsbSupportStatus = () => {
  if (typeof window === "undefined") {
    return {
      available: false,
      message: "WebUSB is only available in a browser.",
    };
  }

  const hasUsbApi = Boolean((navigator as NavigatorWithUsb).usb);
  const isSecure = window.isSecureContext;
  const isLocalhost = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);

  if (hasUsbApi) {
    return {
      available: true,
      message: "WebUSB is available in this browser.",
    };
  }

  if (!isSecure && !isLocalhost) {
    return {
      available: false,
      message: "WebUSB needs desktop Chrome/Edge on localhost or HTTPS.",
    };
  }

  return {
    available: false,
    message: "This browser does not expose WebUSB. Use desktop Chrome/Edge or the Android POS app.",
  };
};

const getWritableEndpoint = (device: UsbDevice) => {
  for (const usbInterface of device.configuration?.interfaces ?? []) {
    for (const alternate of usbInterface.alternates) {
      const endpoint = alternate.endpoints.find(
        (candidate) => candidate.direction === "out" && candidate.type === "bulk",
      );
      if (endpoint) {
        return { endpoint, usbInterface };
      }
    }
  }

  return null;
};

const chunkBytes = (bytes: Uint8Array, chunkSize = 4096) => {
  const chunks: Uint8Array[] = [];
  for (let index = 0; index < bytes.length; index += chunkSize) {
    chunks.push(bytes.slice(index, index + chunkSize));
  }
  return chunks;
};

const printWebUsbBytes = async (bytes: Uint8Array) => {
  const usb = (navigator as NavigatorWithUsb).usb;
  if (!usb) {
    throw new Error(
      "USB printing is not available here. Use the Android POS app, or desktop Chrome/Edge on localhost or HTTPS.",
    );
  }

  const authorizedDevices = await usb.getDevices();
  const device =
    authorizedDevices[0] ??
    (await usb.requestDevice({
      filters: [],
    }));

  await device.open();
  if (!device.configuration) {
    await device.selectConfiguration(1);
  }

  const writable = getWritableEndpoint(device);
  if (!writable) {
    await device.close();
    throw new Error("No writable USB printer endpoint was found.");
  }

  await device.claimInterface(writable.usbInterface.interfaceNumber);
  for (const chunk of chunkBytes(bytes)) {
    const payload = chunk.buffer.slice(
      chunk.byteOffset,
      chunk.byteOffset + chunk.byteLength,
    ) as ArrayBuffer;
    await device.transferOut(writable.endpoint.endpointNumber, payload);
  }
  await device.close();
};

export const printEscPosBytesViaUsb = async (bytes: Uint8Array) => {
  if (isNativeUsbPrinterAvailable()) {
    await printNativeUsbBytes(bytes);
    return;
  }

  await printWebUsbBytes(bytes);
};

export const printEscPosViaUsb = (text: string) =>
  printEscPosBytesViaUsb(buildEscPosBytes(text));
