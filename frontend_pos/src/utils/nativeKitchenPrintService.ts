import { Capacitor } from "@capacitor/core";
import { registerPlugin } from "@capacitor/core";
import { API_BASE_URL, authStorage } from "../api/client";
import { savePrinterSettings, type PrinterSettings } from "./printerSettings";
import type { Order } from "../types/domain";
import { deployment } from "../config/runtime";

interface NativeKitchenPrintServicePlugin {
  configurePrinter: (settings: PrinterSettings) => Promise<NativeKitchenPrintServiceStatus>;
  start: (options: {
    apiBaseUrl: string;
    authToken: string;
    shopName: string;
    printerId: string;
    connectionMode: string;
    bluetoothTransportProfile: string;
    retryBluetoothAfterPartialFailure: boolean;
    myanmarPrintSpacing: "NORMAL" | "COMPACT";
    paperSize: string;
    ipAddress: string;
    port: number;
    pollSeconds: number;
    kitchenLanguage: "EN" | "MM";
    receiptLanguage: "EN" | "MM";
    simulationMode?: boolean;
  }) => Promise<NativeKitchenPrintServiceStatus>;
  stop: () => Promise<NativeKitchenPrintServiceStatus>;
  getStatus: () => Promise<NativeKitchenPrintServiceStatus>;
  getJobs: () => Promise<{ jobs: NativeKitchenPrintJob[] }>;
  enqueueOrder: (options: {
    order: Record<string, unknown>;
    manual?: boolean;
  }) => Promise<{ job: NativeKitchenPrintJob }>;
}

export interface NativeKitchenPrintJob {
  id: string;
  orderId: string;
  orderNumber?: string;
  status: "pending" | "printing" | "success" | "failed";
  attempts: number;
  manual?: boolean;
  lastError?: string;
  createdAt?: number;
  updatedAt?: number;
  printedAt?: number;
}

export interface NativeKitchenPrintServiceStatus {
  enabled: boolean;
  running?: boolean;
  connectionMode?: string;
  lastError?: string;
  lastPrintedAt?: number;
  kitchenLanguage?: string;
  kitchenLanguageConfigured?: boolean;
  receiptLanguage?: "EN" | "MM";
  bluetoothTransportProfile?: "AUTO" | "BLE_RELIABLE" | "SPP";
  retryBluetoothAfterPartialFailure?: boolean;
  myanmarPrintSpacing?: "NORMAL" | "COMPACT";
  jobs?: NativeKitchenPrintJob[];
  simulationMode?: boolean;
  printingRevision?: string;
  appVersion?: string;
  appVersionCode?: number;
}

const NativeKitchenPrintService = registerPlugin<NativeKitchenPrintServicePlugin>(
  "NativeKitchenPrintService",
);

export const isNativeKitchenPrintServiceAvailable = () => Capacitor.isNativePlatform();

export const saveAndSyncPrinterSettings = async (settings: PrinterSettings) => {
  savePrinterSettings(settings);
  if (!isNativeKitchenPrintServiceAvailable()) return null;
  try {
    // This operation never starts/restarts the service or processes the queue.
    return await NativeKitchenPrintService.configurePrinter(settings);
  } catch {
    throw new Error(
      "Settings saved on this screen, but Android printer settings could not be updated. Check the native language below, install the matching APK if needed, and save again before printing.",
    );
  }
};

export const startNativeKitchenPrintService = (settings: PrinterSettings, shopName: string) => {
  const token = authStorage.getToken();
  if (!token) {
    throw new Error("Please log in before starting background kitchen auto-print.");
  }

  return NativeKitchenPrintService.start({
    apiBaseUrl: API_BASE_URL,
    authToken: token,
    shopName: shopName.trim() || "Your shop",
    printerId: "kitchen",
    connectionMode: settings.connectionMode,
    bluetoothTransportProfile: settings.bluetoothTransportProfile,
    retryBluetoothAfterPartialFailure: settings.retryBluetoothAfterPartialFailure,
    myanmarPrintSpacing: settings.myanmarPrintSpacing,
    paperSize: settings.paperSize,
    ipAddress: settings.ipAddress,
    port: settings.port,
    pollSeconds: 15,
    kitchenLanguage: settings.kitchenLanguage,
    receiptLanguage: settings.receiptLanguage,
    simulationMode: settings.connectionMode === "simulation",
  });
};

export const stopNativeKitchenPrintService = () => NativeKitchenPrintService.stop();

export const getNativeKitchenPrintServiceStatus = () => NativeKitchenPrintService.getStatus();

export const getNativeKitchenPrintJobs = () => NativeKitchenPrintService.getJobs();

const getKitchenPrintableOrder = (order: Order): Order => ({
  ...order,
  ...(deployment.demoMode ? { demoMode: true } : {}),
  items: (order.items ?? []).filter(
    (item) =>
      item.status !== "CANCELLED" &&
      (item.menuItemId || item.menuItem || item.manualPrintToKitchen),
  ),
});

const assertHasKitchenPrintableItems = (order: Order) => {
  if ((order.items ?? []).length === 0) {
    throw new Error("There are no kitchen items to print for this order.");
  }
};

export const enqueueNativeKitchenReprint = (order: Order) => {
  const kitchenOrder = getKitchenPrintableOrder(order);
  assertHasKitchenPrintableItems(kitchenOrder);

  return NativeKitchenPrintService.enqueueOrder({
    order: kitchenOrder as unknown as Record<string, unknown>,
    manual: true,
  });
};

export const enqueueNativeKitchenSessionReprint = (orders: Order[]) => {
  if (orders.length === 0) {
    throw new Error("There are no orders to reprint.");
  }

  const latestOrder = orders.reduce((latest, order) =>
    new Date(order.createdAt ?? 0).getTime() > new Date(latest.createdAt ?? 0).getTime()
      ? order
      : latest,
  );
  const sessionOrder = {
    ...latestOrder,
    items: orders.flatMap((order) => getKitchenPrintableOrder(order).items ?? []),
  };

  return enqueueNativeKitchenReprint(sessionOrder);
};

export const enqueueNativeKitchenOrder = (order: Order) => {
  const kitchenOrder = getKitchenPrintableOrder(order);
  assertHasKitchenPrintableItems(kitchenOrder);

  return NativeKitchenPrintService.enqueueOrder({
    order: kitchenOrder as unknown as Record<string, unknown>,
    manual: false,
  });
};
