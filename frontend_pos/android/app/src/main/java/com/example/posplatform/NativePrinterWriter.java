package com.example.posplatform;

import com.example.posplatform.printing.PrinterAccess;
import com.example.posplatform.printing.BluetoothPrintFallback;
import com.example.posplatform.printing.PrinterWriteException;
import com.example.posplatform.printing.UsbTransfer;
import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.util.Log;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class NativePrinterWriter {
    private static final int BLUETOOTH_DRAIN_DELAY_MS = 3000;
    private static final String BT_PREFS_NAME = "pos_platform_native_bluetooth_printer";
    private static final String BT_PREF_ADDRESS = "address";
    private static final String USB_PREFS_NAME = "pos_platform_native_usb_printer";
    private static final String USB_PREF_DEVICE_NAME = "deviceName";
    private static final UUID PRINTER_SERVICE_UUID = UUID.fromString("e7810a71-73ae-499d-8c15-faa9aef0c3f2");
    private static final UUID PRINTER_CHARACTERISTIC_UUID = UUID.fromString("bef8d6c9-9c21-4c9e-b632-bd58c1009f9f");
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb");
    private static final String LOG_TAG = "KitchenPrinterWriter";

    private NativePrinterWriter() {}

    public static void print(
        Context context,
        String mode,
        String ipAddress,
        int port,
        byte[] bytes
    ) throws Exception {
        print(context, mode, ipAddress, port, bytes, "caller=foreground", "AUTO", false);
    }

    public static void print(Context context, String mode, String ipAddress, int port,
        byte[] bytes, String diagnostics, String bluetoothProfile, boolean retryAfterPartialFailure) throws Exception {
        String key = "network_ip".equals(mode)
            ? "network:" + (ipAddress == null ? "" : ipAddress.trim()) + ":" + (port > 0 ? port : 9100)
            : mode;
        PrinterAccess.run(key, () -> {
            if ("bluetooth".equals(mode)) {
                printBluetooth(context, bytes, diagnostics, bluetoothProfile, retryAfterPartialFailure);
            } else if ("usb".equals(mode)) {
                printUsb(context, bytes);
            } else if ("network_ip".equals(mode)) {
                printNetwork(ipAddress, port, bytes);
            } else {
                throw new Exception("Background auto-print supports native Bluetooth, USB, or Network/IP printers.");
            }
        });
    }

    private static void printNetwork(String ipAddress, int port, byte[] bytes) throws Exception {
        if (ipAddress == null || ipAddress.trim().isEmpty()) {
            throw new Exception("Network printer IP address is missing.");
        }

        boolean writeStarted = false;
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(ipAddress.trim(), port > 0 ? port : 9100), 5000);
            socket.setSoTimeout(5000);
            OutputStream outputStream = socket.getOutputStream();
            writeStarted = true;
            outputStream.write(bytes);
            outputStream.flush();
        } catch (Exception error) {
            throw new PrinterWriteException("network_ip", writeStarted ? "write/close" : "connect", 0, writeStarted, error);
        }
    }

    private static void printUsb(Context context, byte[] bytes) throws Exception {
        UsbManager usbManager = (UsbManager) context.getSystemService(Context.USB_SERVICE);
        SharedPreferences prefs = RestaurantTarget.printerPrefs(context, USB_PREFS_NAME);
        String savedDeviceName = prefs.getString(USB_PREF_DEVICE_NAME, "");
        if (savedDeviceName.isEmpty()) {
            throw new Exception("No USB printer selected.");
        }

        UsbDevice device = usbManager.getDeviceList().get(savedDeviceName);
        if (device == null) {
            throw new Exception("Saved USB printer is not connected.");
        }
        if (!usbManager.hasPermission(device)) {
            throw new Exception("USB printer permission is missing. Open Settings and run Test Print once.");
        }

        UsbInterface usbInterface = null;
        UsbEndpoint outEndpoint = null;
        for (int interfaceIndex = 0; interfaceIndex < device.getInterfaceCount(); interfaceIndex++) {
            UsbInterface candidateInterface = device.getInterface(interfaceIndex);
            for (int endpointIndex = 0; endpointIndex < candidateInterface.getEndpointCount(); endpointIndex++) {
                UsbEndpoint candidateEndpoint = candidateInterface.getEndpoint(endpointIndex);
                if (candidateEndpoint.getDirection() == UsbConstants.USB_DIR_OUT) {
                    usbInterface = candidateInterface;
                    outEndpoint = candidateEndpoint;
                    break;
                }
            }
            if (outEndpoint != null) break;
        }

        if (usbInterface == null || outEndpoint == null) {
            throw new Exception("No writable USB endpoint found.");
        }

        UsbDeviceConnection connection = usbManager.openDevice(device);
        if (connection == null) {
            throw new Exception("Unable to open USB printer connection.");
        }

        try {
            if (!connection.claimInterface(usbInterface, true)) {
                throw new Exception("Unable to claim USB printer interface.");
            }

            final UsbEndpoint endpoint = outEndpoint;
            UsbTransfer.writeFully(bytes, 4096,
                (data, offset, length) -> connection.bulkTransfer(endpoint, data, offset, length, 5000));
        } finally {
            try {
                connection.releaseInterface(usbInterface);
            } catch (Exception ignored) {}
            connection.close();
        }
    }

    private static void printBluetooth(Context context, byte[] bytes, String diagnostics,
        String bluetoothProfile, boolean retryAfterPartialFailure) throws Exception {
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
        ) {
            throw new Exception("Bluetooth permission is missing.");
        }

        BluetoothManager manager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            throw new Exception("Bluetooth is unavailable or turned off.");
        }

        String address = RestaurantTarget.printerPrefs(context, BT_PREFS_NAME)
            .getString(BT_PREF_ADDRESS, "");
        if (address.isEmpty()) {
            throw new Exception("No Bluetooth printer selected.");
        }

        BluetoothDevice device = adapter.getRemoteDevice(address);
        String selected = BluetoothPrintFallback.print(bytes, bluetoothProfile, retryAfterPartialFailure, (profile, ticket) -> {
            Log.i(LOG_TAG, "Transport attempt=" + profile + " " + diagnostics);
            if ("SPP".equals(profile)) {
                Log.w(LOG_TAG, "Using identical rendered bytes over SPP; verify raster support on paper. " + diagnostics);
                printSppSafe(adapter, device, ticket);
            } else {
                if ("B2".equals(profile)) Thread.sleep(350);
                int chunks = "BR".equals(profile) ? 48 : ("B3".equals(profile) ? 180 : 100);
                int delay = "BR".equals(profile) ? 22 : ("B3".equals(profile) ? 8 : 12);
                printBleProfile(context, device, ticket, chunks, delay, profile, diagnostics);
            }
        });
        Log.i(LOG_TAG, "Transport completed=" + selected + " " + diagnostics +
            "; transport acceptance does not confirm paper output");
    }

    private static void printBleProfile(
        Context context,
        BluetoothDevice device,
        byte[] bytes,
        int requestedChunkSize,
        int delayMs,
        String profile,
        String diagnostics
    ) throws Exception {
        BleCallback callback = new BleCallback();
        BluetoothGatt gatt =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? device.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
                : device.connectGatt(context, false, callback);

        int sentBytes = 0;
        boolean deliveryPossible = false;
        String phase = "connect";
        long startedAt = System.currentTimeMillis();
        try {
            if (gatt == null) throw new Exception("connectGatt returned null.");
            if (!callback.connectedLatch.await(10, TimeUnit.SECONDS)) {
                throw new BlePrintException("BLE " + profile + " connection timed out.", sentBytes);
            }
            callback.throwIfError(sentBytes);

            phase = "mtu";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && gatt.requestMtu(247)) {
                callback.mtuLatch.await(2, TimeUnit.SECONDS);
            }
            callback.throwIfError(sentBytes);

            phase = "services";
            if (!gatt.discoverServices() || !callback.servicesLatch.await(10, TimeUnit.SECONDS)) {
                throw new BlePrintException("BLE " + profile + " service discovery timed out.", sentBytes);
            }
            callback.throwIfError(sentBytes);

            BluetoothGattService service = gatt.getService(PRINTER_SERVICE_UUID);
            BluetoothGattCharacteristic characteristic =
                service == null ? null : service.getCharacteristic(PRINTER_CHARACTERISTIC_UUID);
            if (characteristic == null) {
                throw new BlePrintException("BLE printer characteristic was not found.", sentBytes);
            }

            int properties = characteristic.getProperties();
            boolean noResponse =
                (properties & BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0;
            if (!noResponse && (properties & BluetoothGattCharacteristic.PROPERTY_WRITE) == 0) {
                throw new BlePrintException("BLE printer characteristic is not writable.", sentBytes);
            }

            int activeChunkSize = Math.min(requestedChunkSize, Math.max(20, callback.mtu - 3));
            int writes = 0;
            for (int offset = 0; offset < bytes.length; offset += activeChunkSize) {
                int length = Math.min(activeChunkSize, bytes.length - offset);
                byte[] chunk = new byte[length];
                System.arraycopy(bytes, offset, chunk, 0, length);

                callback.throwIfError(sentBytes);
                phase = "write";
                boolean started;
                Integer startStatus = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    startStatus = gatt.writeCharacteristic(
                            characteristic,
                            chunk,
                            noResponse
                                ? BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
                                : BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                        );
                    started = startStatus == BluetoothGatt.GATT_SUCCESS;
                } else {
                    characteristic.setWriteType(
                        noResponse
                            ? BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
                            : BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                    );
                    characteristic.setValue(chunk);
                    started = gatt.writeCharacteristic(characteristic);
                }
                if (!started) {
                    throw new BlePrintException("BLE " + profile + " write could not start status=" + startStatus, sentBytes);
                }

                deliveryPossible = true;
                if (!noResponse) {
                    Integer status = callback.writeStatuses.poll(3, TimeUnit.SECONDS);
                    if (status == null || status != BluetoothGatt.GATT_SUCCESS) {
                        throw new BlePrintException("BLE " + profile + " acknowledged write status=" + status, sentBytes);
                    }
                }
                sentBytes += length;
                writes++;
                callback.throwIfError(sentBytes);
                Thread.sleep(delayMs);
            }

            Log.d(
                LOG_TAG,
                "BLE " + profile + " success bytes=" + bytes.length +
                " writes=" + writes +
                " mtu=" + callback.mtu +
                " chunk=" + activeChunkSize +
                " totalMs=" + (System.currentTimeMillis() - startedAt)
            );
            phase = "drain";
            Thread.sleep(BLUETOOTH_DRAIN_DELAY_MS);
            callback.throwIfError(sentBytes);
        } catch (Exception error) {
            Log.e(LOG_TAG, "BLE failure " + diagnostics + " profile=" + profile + " phase=" + phase +
                " connectionStatus=" + callback.connectionStatus + " connectionState=" + callback.connectionState +
                " mtu=" + callback.mtu + " acceptedBytes=" + sentBytes + " deliveryPossible=" + deliveryPossible,
                error);
            throw new PrinterWriteException("ble/" + profile, phase, sentBytes, deliveryPossible, error);
        } finally {
            try {
                if (gatt != null) gatt.disconnect();
            } catch (Exception ignored) {}
            try {
                if (gatt != null) gatt.close();
            } catch (Exception closeError) {
                Log.w(LOG_TAG, "BLE close failed", closeError);
            }
        }
    }

    private static void printSppSafe(
        BluetoothAdapter adapter,
        BluetoothDevice device,
        byte[] bytes
    ) throws Exception {
        if (device.getBondState() != BluetoothDevice.BOND_BONDED) {
            throw new Exception("SPP fallback requires a paired printer.");
        }

        adapter.cancelDiscovery();
        BluetoothSocket socket = null;
        boolean writeStarted = false;
        int sentBytes = 0;
        try {
            try {
                socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                socket.connect();
            } catch (Exception secureError) {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Exception ignored) {}
                }
                socket = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                socket.connect();
            }
            OutputStream output = socket.getOutputStream();
            for (int offset = 0; offset < bytes.length; offset += 128) {
                int length = Math.min(128, bytes.length - offset);
                writeStarted = true;
                output.write(bytes, offset, length);
                sentBytes += length;
                output.flush();
                Thread.sleep(20);
            }
            output.flush();
            Thread.sleep(BLUETOOTH_DRAIN_DELAY_MS);
        } catch (Exception error) {
            throw new PrinterWriteException("spp", writeStarted ? "write/drain" : "connect", sentBytes, writeStarted, error);
        } finally {
            if (socket != null) {
                try {
                    socket.close();
                } catch (Exception ignored) {}
            }
        }
    }

    private static final class BleCallback extends android.bluetooth.BluetoothGattCallback {
        private final CountDownLatch connectedLatch;
        private final CountDownLatch servicesLatch;
        private final CountDownLatch mtuLatch;
        private final ArrayBlockingQueue<Integer> writeStatuses;
        private final AtomicReference<Exception> errorRef;
        private volatile int mtu = 23;
        private volatile Integer connectionStatus;
        private volatile Integer connectionState;

        private BleCallback() {
            connectedLatch = new CountDownLatch(1);
            servicesLatch = new CountDownLatch(1);
            mtuLatch = new CountDownLatch(1);
            writeStatuses = new ArrayBlockingQueue<>(8);
            errorRef = new AtomicReference<>();
        }

        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            connectionStatus = status;
            connectionState = newState;
            if (status != BluetoothGatt.GATT_SUCCESS || newState == BluetoothProfile.STATE_DISCONNECTED) {
                errorRef.compareAndSet(null, new Exception("BLE connection status=" + status + " state=" + newState));
            }
            if (newState == BluetoothProfile.STATE_CONNECTED || newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                connectedLatch.countDown();
            }
        }

        @Override
        public void onMtuChanged(BluetoothGatt gatt, int negotiatedMtu, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS) mtu = Math.max(23, negotiatedMtu);
            mtuLatch.countDown();
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                errorRef.set(new Exception("BLE service discovery status=" + status));
            }
            servicesLatch.countDown();
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, int status) {
            writeStatuses.offer(status);
            if (status != BluetoothGatt.GATT_SUCCESS) {
                errorRef.compareAndSet(null, new Exception("BLE characteristic write status=" + status));
            }
        }

        private void throwIfError(int sentBytes) throws BlePrintException {
            Exception error = errorRef.get();
            if (error != null) throw new BlePrintException(error, sentBytes);
        }
    }

    private static final class BlePrintException extends Exception {
        private final int sentBytes;

        private BlePrintException(String message, int sentBytes) {
            super(message);
            this.sentBytes = sentBytes;
        }

        private BlePrintException(Exception cause, int sentBytes) {
            super(cause.getMessage(), cause);
            this.sentBytes = sentBytes;
        }

        public int getSentBytes() {
            return sentBytes;
        }
    }
}
