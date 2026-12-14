import type { PrinterSettings } from "./printerSettings";
import {
  isNativeBluetoothPrinterAvailable,
  printNativeBluetoothBytes,
} from "./nativeBluetoothPrinter";

type BluetoothServiceUUID = string | number;
type BluetoothCharacteristicUUID = string | number;

interface BluetoothRequestDeviceFilter {
  name?: string;
  namePrefix?: string;
  services?: BluetoothServiceUUID[];
}

interface RequestDeviceOptions {
  filters?: BluetoothRequestDeviceFilter[];
  acceptAllDevices?: boolean;
  optionalServices?: BluetoothServiceUUID[];
}

interface BluetoothRemoteGATTCharacteristic {
  properties: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValue: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
}

interface BluetoothRemoteGATTService {
  getCharacteristic: (
    characteristic: BluetoothCharacteristicUUID,
  ) => Promise<BluetoothRemoteGATTCharacteristic>;
  getCharacteristics?: () => Promise<BluetoothRemoteGATTCharacteristic[]>;
}

interface BluetoothRemoteGATTServer {
  connected: boolean;
  connect: () => Promise<BluetoothRemoteGATTServer>;
  getPrimaryService: (service: BluetoothServiceUUID) => Promise<BluetoothRemoteGATTService>;
}

interface BluetoothDevice {
  gatt?: BluetoothRemoteGATTServer;
}

interface WebBluetooth {
  requestDevice: (options: RequestDeviceOptions) => Promise<BluetoothDevice>;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: WebBluetooth;
}

const VENDOR_BLE_PRINTER_SERVICE_UUID = "e7810a71-73ae-499d-8c15-faa9aef0c3f2";
const VENDOR_BLE_PRINTER_CHARACTERISTIC_UUID = "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f";

const COMMON_SERVICE_UUIDS = [
  VENDOR_BLE_PRINTER_SERVICE_UUID,
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
];

const COMMON_CHARACTERISTIC_UUIDS = [
  VENDOR_BLE_PRINTER_CHARACTERISTIC_UUID,
  "00002af1-0000-1000-8000-00805f9b34fb",
  "0000ffe1-0000-1000-8000-00805f9b34fb",
  "0000ff01-0000-1000-8000-00805f9b34fb",
  "49535343-8841-43f4-a8d4-ecbe34729bb3",
];

const chunkBytes = (bytes: Uint8Array, chunkSize = 20) => {
  const chunks: Uint8Array[] = [];
  for (let index = 0; index < bytes.length; index += chunkSize) {
    chunks.push(bytes.slice(index, index + chunkSize));
  }
  return chunks;
};

const encodeEscPosText = (text: string) => {
  const bytes: number[] = [];

  for (const character of text.replace(/\r?\n/g, "\n")) {
    const code = character.charCodeAt(0);
    if (character === "฿") {
      bytes.push(0x80);
    } else if (character === "\n" || (code >= 0x20 && code <= 0x7e)) {
      bytes.push(code);
    }
  }

  return bytes;
};

export const buildEscPosBytes = (text: string) => {
  const initialize = [0x1b, 0x40];
  const thaiCodePage = [0x1b, 0x74, 0x1e];
  const leftAlign = [0x1b, 0x61, 0x00];
  const feed = [0x0a, 0x0a, 0x0a];
  const cut = [0x1d, 0x56, 0x42, 0x00];
  const body = encodeEscPosText(text);

  return new Uint8Array([...initialize, ...thaiCodePage, ...leftAlign, ...body, ...feed, ...cut]);
};

const writeToCharacteristic = async (
  characteristic: BluetoothRemoteGATTCharacteristic,
  bytes: Uint8Array,
) => {
  for (const chunk of chunkBytes(bytes)) {
    const payload = chunk.buffer.slice(
      chunk.byteOffset,
      chunk.byteOffset + chunk.byteLength,
    ) as ArrayBuffer;

    if (characteristic.writeValueWithoutResponse && characteristic.properties.writeWithoutResponse) {
      await characteristic.writeValueWithoutResponse(payload);
    } else {
      await characteristic.writeValue(payload);
    }
  }
};

export const printEscPosBytesViaBluetooth = async (
  bytes: Uint8Array,
  settings: PrinterSettings,
) => {
  if (isNativeBluetoothPrinterAvailable()) {
    await printNativeBluetoothBytes(bytes);
    return;
  }

  const bluetooth = (navigator as NavigatorWithBluetooth).bluetooth;

  if (!bluetooth) {
    throw new Error(
      "Bluetooth printing is not supported by this browser. Use Android Chrome, desktop Chrome/Edge on localhost or HTTPS, or use a bridge app.",
    );
  }

  const deviceName = settings.bluetoothDeviceName.trim();
  const device = await bluetooth.requestDevice({
    filters: deviceName ? [{ namePrefix: deviceName }] : undefined,
    acceptAllDevices: !deviceName,
    optionalServices: COMMON_SERVICE_UUIDS,
  });

  const server = await device.gatt?.connect();
  if (!server?.connected) {
    throw new Error("Unable to connect to the Bluetooth printer.");
  }

  for (const serviceUuid of COMMON_SERVICE_UUIDS) {
    try {
      const service = await server.getPrimaryService(serviceUuid);

      for (const characteristicUuid of COMMON_CHARACTERISTIC_UUIDS) {
        try {
          const characteristic = await service.getCharacteristic(characteristicUuid);
          if (characteristic.properties.write || characteristic.properties.writeWithoutResponse) {
            await writeToCharacteristic(characteristic, bytes);
            return;
          }
        } catch {
          /* try the next common characteristic */
        }
      }

      const characteristics = await service.getCharacteristics?.();
      const writable = characteristics?.find(
        (characteristic) =>
          characteristic.properties.write || characteristic.properties.writeWithoutResponse,
      );

      if (writable) {
        await writeToCharacteristic(writable, bytes);
        return;
      }
    } catch {
      /* try the next common service */
    }
  }

  throw new Error(
    "Connected, but no writable printer service was found. This printer may be Bluetooth Classic and needs a bridge app.",
  );
};

export const printEscPosViaBluetooth = (text: string, settings: PrinterSettings) =>
  printEscPosBytesViaBluetooth(buildEscPosBytes(text), settings);
