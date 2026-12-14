import { Capacitor } from "@capacitor/core";

export type PrinterConnectionMode =
  | "browser"
  | "network_ip"
  | "bluetooth"
  | "usb"
  | "medium_app"
  | "simulation";

export type PrinterPaperSize = "58mm" | "80mm";
export type KitchenPrintLanguage = "EN" | "MM";
export type ReceiptPrintLanguage = "EN" | "MM";
export type BluetoothTransportProfile = "AUTO" | "BLE_RELIABLE" | "SPP";
export type MyanmarPrintSpacing = "NORMAL" | "COMPACT";

export interface PrinterSettings {
  printerName: string;
  connectionMode: PrinterConnectionMode;
  bluetoothTransportProfile: BluetoothTransportProfile;
  retryBluetoothAfterPartialFailure: boolean;
  myanmarPrintSpacing: MyanmarPrintSpacing;
  paperSize: PrinterPaperSize;
  kitchenLanguage: KitchenPrintLanguage;
  receiptLanguage: ReceiptPrintLanguage;
  autoPrint: boolean;
  ipAddress: string;
  port: number;
  bluetoothDeviceName: string;
  usbDeviceName: string;
  mediumAppName: string;
}

const PRINTER_SETTINGS_KEY = "pos-platform.printerSettings.v1";

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  printerName: "Cashier Printer",
  connectionMode: "browser",
  bluetoothTransportProfile: "AUTO",
  retryBluetoothAfterPartialFailure: false,
  myanmarPrintSpacing: "NORMAL",
  paperSize: "80mm",
  kitchenLanguage: "EN",
  receiptLanguage: "EN",
  autoPrint: true,
  ipAddress: "",
  port: 9100,
  bluetoothDeviceName: "",
  usbDeviceName: "",
  mediumAppName: "",
};

const isConnectionMode = (value: unknown): value is PrinterConnectionMode =>
  value === "browser" ||
  value === "network_ip" ||
  value === "bluetooth" ||
  value === "usb" ||
  value === "medium_app" ||
  value === "simulation";

const isPaperSize = (value: unknown): value is PrinterPaperSize =>
  value === "58mm" || value === "80mm";

export const normalizeKitchenLanguage = (value: unknown): KitchenPrintLanguage | undefined => {
  const normalized = typeof value === "string" ? value.trim().toUpperCase() : "";
  return normalized === "EN" || normalized === "MM" ? normalized : undefined;
};

const isReceiptLanguage = (value: unknown): value is ReceiptPrintLanguage =>
  value === "EN" || value === "MM";

const getNewInstallPrinterSettings = (): PrinterSettings => ({
  ...DEFAULT_PRINTER_SETTINGS,
  connectionMode:
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android"
      ? "bluetooth"
      : DEFAULT_PRINTER_SETTINGS.connectionMode,
});

export const getPrinterSettings = (): PrinterSettings => {
  if (typeof window === "undefined") {
    return DEFAULT_PRINTER_SETTINGS;
  }

  try {
    const rawSettings = window.localStorage.getItem(PRINTER_SETTINGS_KEY);
    if (!rawSettings) {
      return getNewInstallPrinterSettings();
    }

    const parsed = JSON.parse(rawSettings) as Partial<PrinterSettings>;

    return {
      printerName: parsed.printerName?.trim() || DEFAULT_PRINTER_SETTINGS.printerName,
      connectionMode: isConnectionMode(parsed.connectionMode)
        ? parsed.connectionMode
        : DEFAULT_PRINTER_SETTINGS.connectionMode,
      bluetoothTransportProfile:
        parsed.bluetoothTransportProfile === "BLE_RELIABLE" || parsed.bluetoothTransportProfile === "SPP"
          ? parsed.bluetoothTransportProfile
          : "AUTO",
      retryBluetoothAfterPartialFailure: parsed.retryBluetoothAfterPartialFailure === true,
      myanmarPrintSpacing: parsed.myanmarPrintSpacing === "COMPACT" ? "COMPACT" : "NORMAL",
      paperSize: isPaperSize(parsed.paperSize)
        ? parsed.paperSize
        : DEFAULT_PRINTER_SETTINGS.paperSize,
      kitchenLanguage:
        normalizeKitchenLanguage(parsed.kitchenLanguage) ??
        DEFAULT_PRINTER_SETTINGS.kitchenLanguage,
      receiptLanguage: isReceiptLanguage(parsed.receiptLanguage)
        ? parsed.receiptLanguage
        : DEFAULT_PRINTER_SETTINGS.receiptLanguage,
      autoPrint:
        typeof parsed.autoPrint === "boolean"
          ? parsed.autoPrint
          : DEFAULT_PRINTER_SETTINGS.autoPrint,
      ipAddress: parsed.ipAddress?.trim() || "",
      port:
        typeof parsed.port === "number" && Number.isFinite(parsed.port) && parsed.port > 0
          ? parsed.port
          : DEFAULT_PRINTER_SETTINGS.port,
      bluetoothDeviceName: parsed.bluetoothDeviceName?.trim() || "",
      usbDeviceName: parsed.usbDeviceName?.trim() || "",
      mediumAppName: parsed.mediumAppName?.trim() || "",
    };
  } catch {
    return DEFAULT_PRINTER_SETTINGS;
  }
};

export const savePrinterSettings = (settings: PrinterSettings) => {
  window.localStorage.setItem(PRINTER_SETTINGS_KEY, JSON.stringify(settings));
};

export const getPrinterConnectionLabel = (mode: PrinterConnectionMode) => {
  switch (mode) {
    case "network_ip":
      return "Network / IP Printer";
    case "medium_app":
      return "Phone Medium App";
    case "bluetooth":
      return "Bluetooth Printer";
    case "usb":
      return "USB Printer";
    case "browser":
      return "Browser Print";
    case "simulation":
      return "Simulation Printer";
    default:
      return "Browser Print";
  }
};
