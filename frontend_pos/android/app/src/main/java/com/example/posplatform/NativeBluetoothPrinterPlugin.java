package com.example.posplatform;

import com.example.posplatform.printing.PrinterAccess;
import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothSocket;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.OutputStream;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(
    name = "NativeBluetoothPrinter",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.ACCESS_FINE_LOCATION
            },
            alias = "bluetooth"
        )
    }
)
public class NativeBluetoothPrinterPlugin extends Plugin {

    private static final String PREFS_NAME = "pos_platform_native_bluetooth_printer";
    private static final String PREF_ADDRESS = "address";
    private static final String PREF_NAME = "name";
    private static final UUID PRINTER_SERVICE_UUID = UUID.fromString("e7810a71-73ae-499d-8c15-faa9aef0c3f2");
    private static final UUID PRINTER_CHARACTERISTIC_UUID = UUID.fromString("bef8d6c9-9c21-4c9e-b632-bd58c1009f9f");
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb");
    private static final int DEFAULT_CHUNK_SIZE = 20;
    private static final int DEFAULT_WRITE_DELAY_MS = 35;
    private static final int DEFAULT_TIMEOUT_MS = 15000;
    private static final int DEFAULT_REQUEST_MTU = 247;
    private static final int RECONNECT_DELAY_MS = 300;
    private static final int POST_WRITE_DRAIN_DELAY_MS = 2000;
    private static final String LOG_TAG = "PosBtPrinter";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void requestBluetoothPermissions(PluginCall call) {
        if (hasBluetoothPermission()) {
            resolvePermissionResult(call);
            return;
        }

        requestPermissionForAlias("bluetooth", call, "bluetoothPermissionCallback");
    }

    @PermissionCallback
    private void bluetoothPermissionCallback(PluginCall call) {
        resolvePermissionResult(call);
    }

    @PluginMethod
    public void findDevices(PluginCall call) {
        if (!hasBluetoothPermission()) {
            call.reject("Bluetooth permission is required. Tap Find Printer and allow Bluetooth access.");
            return;
        }

        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            call.reject("Bluetooth is not available on this Android device.");
            return;
        }

        if (!adapter.isEnabled()) {
            call.reject("Bluetooth is turned off. Turn on Bluetooth and try again.");
            return;
        }

        Map<String, JSObject> devices = new LinkedHashMap<>();
        AtomicBoolean scanResolved = new AtomicBoolean(false);
        addBondedDevices(adapter, devices);

        BluetoothLeScanner scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            resolveDevices(call, devices);
            return;
        }

        ScanCallback scanCallback = new ScanCallback() {
            @Override
            public void onScanResult(int callbackType, ScanResult result) {
                BluetoothDevice device = result.getDevice();
                if (device == null) {
                    return;
                }

                JSObject item = buildDeviceObject(device);
                item.put("rssi", result.getRssi());
                devices.put(device.getAddress(), item);
            }

            @Override
            public void onScanFailed(int errorCode) {
                if (scanResolved.compareAndSet(false, true)) {
                    resolveDevices(call, devices);
                }
            }
        };

        try {
            scanner.startScan(scanCallback);
        } catch (Exception error) {
            resolveDevices(call, devices);
            return;
        }

        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            try {
                scanner.stopScan(scanCallback);
            } catch (Exception ignored) {}
            if (scanResolved.compareAndSet(false, true)) {
                resolveDevices(call, devices);
            }
        }, 5000);
    }

    @PluginMethod
    public void selectDevice(PluginCall call) {
        String address = call.getString("address", "").trim();
        String name = call.getString("name", "").trim();

        if (address.isEmpty()) {
            call.reject("Bluetooth device address is required.");
            return;
        }

        getPrefs().edit().putString(PREF_ADDRESS, address).putString(PREF_NAME, name).apply();

        JSObject result = new JSObject();
        result.put("address", address);
        result.put("name", name);
        call.resolve(result);
    }

    @PluginMethod
    public void getSelectedDevice(PluginCall call) {
        JSObject result = getSavedDevice();
        call.resolve(result);
    }

    @PluginMethod
    public void clearSelectedDevice(PluginCall call) {
        getPrefs().edit().remove(PREF_ADDRESS).remove(PREF_NAME).apply();

        JSObject result = new JSObject();
        result.put("cleared", true);
        call.resolve(result);
    }

    @PluginMethod
    public void print(PluginCall call) {
        if (!hasBluetoothPermission()) {
            call.reject("Bluetooth permission is required before printing.");
            return;
        }

        String base64 = call.getString("base64", "");
        String address = call.getString("address", getPrefs().getString(PREF_ADDRESS, "")).trim();
        if (address.isEmpty()) {
            call.reject("No Bluetooth printer selected. Choose a printer in Settings first.");
            return;
        }

        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            call.reject("Invalid print payload.", error);
            return;
        }

        int chunkSize = Math.max(20, call.getInt("chunkSize", DEFAULT_CHUNK_SIZE));
        int writeDelayMs = Math.max(5, call.getInt("writeDelayMs", DEFAULT_WRITE_DELAY_MS));
        int timeoutMs = Math.max(DEFAULT_TIMEOUT_MS, call.getInt("timeoutMs", DEFAULT_TIMEOUT_MS));
        int requestMtu = Math.max(23, Math.min(517, call.getInt("requestMtu", DEFAULT_REQUEST_MTU)));

        executor.submit(() ->
            printOnBleDevice(call, address, bytes, chunkSize, writeDelayMs, timeoutMs, requestMtu)
        );
    }

    @PluginMethod
    public void printSpp(PluginCall call) {
        if (!hasBluetoothPermission()) {
            call.reject("Bluetooth permission is required before SPP printing.");
            return;
        }

        String base64 = call.getString("base64", "");
        String address = call.getString("address", getPrefs().getString(PREF_ADDRESS, "")).trim();
        if (address.isEmpty()) {
            call.reject("No Bluetooth printer selected. Pair and select the printer first.");
            return;
        }

        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            call.reject("Invalid SPP print payload.", error);
            return;
        }

        int chunkSize = Math.max(64, Math.min(4096, call.getInt("chunkSize", 128)));
        int writeDelayMs = Math.max(0, Math.min(100, call.getInt("writeDelayMs", 20)));
        executor.submit(() -> printOnSppDevice(call, address, bytes, chunkSize, writeDelayMs));
    }

    private void printOnSppDevice(PluginCall call, String address, byte[] bytes, int chunkSize, int writeDelayMs) {
        try {
            PrinterAccess.run("bluetooth", () -> printOnSppDeviceUnlocked(call, address, bytes, chunkSize, writeDelayMs));
        } catch (Exception error) {
            call.reject("Printer operation failed: " + error.getMessage(), error);
        }
    }

    private void printOnSppDeviceUnlocked(
        PluginCall call,
        String address,
        byte[] bytes,
        int chunkSize,
        int writeDelayMs
    ) {
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Bluetooth is unavailable or turned off.");
            return;
        }

        BluetoothDevice device;
        try {
            device = adapter.getRemoteDevice(address);
        } catch (IllegalArgumentException error) {
            call.reject("Saved Bluetooth printer address is invalid.", error);
            return;
        }

        if (device.getBondState() != BluetoothDevice.BOND_BONDED) {
            call.reject("Classic SPP requires the printer to be paired in Android Bluetooth settings first.");
            return;
        }

        BluetoothSocket socket = null;
        long startedAtMs = System.currentTimeMillis();
        int writeCount = 0;
        try {
            adapter.cancelDiscovery();
            Log.d(
                LOG_TAG,
                "SPP transfer profile bytes=" + bytes.length +
                " chunk=" + chunkSize +
                " delayMs=" + writeDelayMs +
                " deviceType=" + getDeviceType(device)
            );

            try {
                socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                socket.connect();
            } catch (Exception secureError) {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Exception ignored) {}
                }
                Log.d(LOG_TAG, "Secure SPP connection failed; retrying insecure RFCOMM");
                socket = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                socket.connect();
            }

            OutputStream outputStream = socket.getOutputStream();
            for (int offset = 0; offset < bytes.length; offset += chunkSize) {
                int length = Math.min(chunkSize, bytes.length - offset);
                outputStream.write(bytes, offset, length);
                outputStream.flush();
                writeCount++;
                if (writeDelayMs > 0) {
                    Thread.sleep(writeDelayMs);
                }
            }

            Log.d(
                LOG_TAG,
                "SPP payload sent bytes=" + bytes.length +
                " writes=" + writeCount +
                " chunk=" + chunkSize +
                " totalMs=" + (System.currentTimeMillis() - startedAtMs)
            );
            Thread.sleep(POST_WRITE_DRAIN_DELAY_MS);
            JSObject result = new JSObject();
            result.put("printed", true);
            result.put("transport", "spp");
            call.resolve(result);
        } catch (Exception error) {
            Log.e(LOG_TAG, "SPP printer test failed", error);
            call.reject(
                "Classic SPP printing failed. Confirm the printer supports SPP and is paired in Android settings.",
                error
            );
        } finally {
            if (socket != null) {
                try {
                    socket.close();
                } catch (Exception ignored) {}
            }
        }
    }

    private void printOnBleDevice(PluginCall call, String address, byte[] bytes, int chunkSize, int writeDelayMs, int timeoutMs, int requestMtu) {
        try {
            PrinterAccess.run("bluetooth", () -> printOnBleDeviceUnlocked(call, address, bytes, chunkSize, writeDelayMs, timeoutMs, requestMtu));
        } catch (Exception error) {
            call.reject("Printer operation failed: " + error.getMessage(), error);
        }
    }

    private void printOnBleDeviceUnlocked(
        PluginCall call,
        String address,
        byte[] bytes,
        int chunkSize,
        int writeDelayMs,
        int timeoutMs,
        int requestMtu
    ) {
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            call.reject("Bluetooth is not available on this Android device.");
            return;
        }

        if (!adapter.isEnabled()) {
            call.reject("Bluetooth is turned off. Turn on Bluetooth and try again.");
            return;
        }

        BluetoothDevice device;
        try {
            device = adapter.getRemoteDevice(address);
        } catch (IllegalArgumentException error) {
            call.reject("Saved Bluetooth printer address is invalid. Select the printer again.", error);
            return;
        }

        NativeBlePrintSession session = new NativeBlePrintSession(
            call,
            bytes,
            device,
            getContext(),
            getDeviceType(device),
            chunkSize,
            writeDelayMs,
            timeoutMs,
            requestMtu
        );
        session.connectWithPreferredTransport();
        session.await();
    }

    private BluetoothAdapter getBluetoothAdapter() {
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return manager == null ? null : manager.getAdapter();
    }

    private boolean hasBluetoothPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return getPermissionState("bluetooth") == PermissionState.GRANTED;
        }

        return getActivity().checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void resolvePermissionResult(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", hasBluetoothPermission());
        call.resolve(result);
    }

    private String getDeviceName(BluetoothDevice device) {
        String name = device.getName();
        return name == null || name.trim().isEmpty() ? "Unnamed Bluetooth Device" : name.trim();
    }

    private String getDeviceType(BluetoothDevice device) {
        switch (device.getType()) {
            case BluetoothDevice.DEVICE_TYPE_CLASSIC:
                return "classic";
            case BluetoothDevice.DEVICE_TYPE_LE:
                return "ble";
            case BluetoothDevice.DEVICE_TYPE_DUAL:
                return "dual";
            default:
                return "unknown";
        }
    }

    private void addBondedDevices(BluetoothAdapter adapter, Map<String, JSObject> devices) {
        Set<BluetoothDevice> bondedDevices = adapter.getBondedDevices();
        for (BluetoothDevice device : bondedDevices) {
            devices.put(device.getAddress(), buildDeviceObject(device));
        }
    }

    private JSObject buildDeviceObject(BluetoothDevice device) {
        JSObject item = new JSObject();
        item.put("name", getDeviceName(device));
        item.put("address", device.getAddress());
        item.put("type", getDeviceType(device));
        return item;
    }

    private void resolveDevices(PluginCall call, Map<String, JSObject> devices) {
        JSArray deviceList = new JSArray();
        for (JSObject device : devices.values()) {
            deviceList.put(device);
        }

        JSObject result = new JSObject();
        result.put("devices", deviceList);
        call.resolve(result);
    }

    private SharedPreferences getPrefs() {
        return RestaurantTarget.printerPrefs(getContext(), PREFS_NAME);
    }

    private JSObject getSavedDevice() {
        JSObject result = new JSObject();
        String address = getPrefs().getString(PREF_ADDRESS, "");
        String name = getPrefs().getString(PREF_NAME, "");
        result.put("address", address);
        result.put("name", name);
        result.put("selected", !address.isEmpty());
        return result;
    }

    private static String describeGattStatus(int status) {
        switch (status) {
            case BluetoothGatt.GATT_SUCCESS:
                return "success";
            case 8:
                return "connection timeout";
            case 19:
                return "remote device terminated connection";
            case 22:
                return "connection terminated by local host";
            case 133:
                return "generic GATT error";
            default:
                return "status " + status;
        }
    }

    private static class NativeBlePrintSession extends BluetoothGattCallback {

        private final PluginCall call;
        private final byte[] bytes;
        private final BluetoothDevice device;
        private final Context context;
        private final String deviceType;
        private final int requestedChunkSize;
        private final int writeDelayMs;
        private final int timeoutMs;
        private final int requestedMtu;
        private final CountDownLatch finished = new CountDownLatch(1);
        private BluetoothGatt gatt;
        private BluetoothGattCharacteristic characteristic;
        private volatile int offset = 0;
        private volatile boolean resolved = false;
        private boolean draining = false;
        private boolean writeWithoutResponse = false;
        private boolean serviceDiscoveryStarted = false;
        private int negotiatedMtu = 23;
        private int reconnectAttempt = 0;
        private int writeCount = 0;
        private final long startedAtMs = System.currentTimeMillis();
        private long firstWriteAtMs = 0;
        private final Handler handler = new Handler(Looper.getMainLooper());

        NativeBlePrintSession(
            PluginCall call,
            byte[] bytes,
            BluetoothDevice device,
            Context context,
            String deviceType,
            int requestedChunkSize,
            int writeDelayMs,
            int timeoutMs,
            int requestedMtu
        ) {
            this.call = call;
            this.bytes = bytes;
            this.device = device;
            this.context = context;
            this.deviceType = deviceType;
            this.requestedChunkSize = requestedChunkSize;
            this.writeDelayMs = writeDelayMs;
            this.timeoutMs = timeoutMs;
            this.requestedMtu = requestedMtu;
        }

        void connectWithPreferredTransport() {
            Log.d(LOG_TAG, "Connecting to BLE printer " + device.getAddress() + " type=" + deviceType + " transport=LE");
            BluetoothGatt nextGatt =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? device.connectGatt(context, false, this, BluetoothDevice.TRANSPORT_LE)
                    : device.connectGatt(context, false, this);
            this.gatt = nextGatt;
        }

        synchronized void reconnectWithAutoTransport() {
            if (resolved) return;
            Log.d(LOG_TAG, "Retrying printer connection with auto transport attempt=" + reconnectAttempt);
            BluetoothGatt nextGatt = device.connectGatt(context, false, this);
            this.gatt = nextGatt;
        }

        void await() {
            try {
                if (!finished.await(timeoutMs, TimeUnit.MILLISECONDS) && !resolved) {
                    reject("Bluetooth printer timed out. Turn the printer on and select it again.", null);
                }
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                reject("Bluetooth printing was interrupted.", error);
            } finally {
                handler.removeCallbacksAndMessages(null);
                if (gatt != null) {
                    try { gatt.disconnect(); } catch (Exception error) { Log.w(LOG_TAG, "BLE disconnect failed", error); }
                    try { gatt.close(); } catch (Exception error) { Log.w(LOG_TAG, "BLE close failed", error); }
                }
            }
        }

        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            if (resolved) return;
            Log.d(LOG_TAG, "Connection state changed status=" + status + " newState=" + newState);
            if (status != BluetoothGatt.GATT_SUCCESS) {
                if (!resolved && offset == 0 && (status == 8 || status == 133) && reconnectAttempt < 1) {
                    reconnectAttempt++;
                    try {
                        gatt.close();
                    } catch (Exception ignored) {}
                    handler.postDelayed(this::reconnectWithAutoTransport, RECONNECT_DELAY_MS);
                    return;
                }

                reject(
                    "Unable to connect to the Bluetooth printer (" + describeGattStatus(status) + "). " +
                    "Check that the printer is powered on, nearby, and not already connected to another device.",
                    null
                );
                return;
            }

            if (newState == BluetoothProfile.STATE_CONNECTED) {
                serviceDiscoveryStarted = false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && gatt.requestMtu(requestedMtu)) {
                    Log.d(LOG_TAG, "Requested BLE MTU=" + requestedMtu);
                    handler.postDelayed(() -> startServiceDiscovery(gatt), 1200);
                } else {
                    startServiceDiscovery(gatt);
                }
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED && !resolved) {
                reject("Bluetooth printer disconnected.", null);
            }
        }

        @Override
        public void onMtuChanged(BluetoothGatt gatt, int mtu, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS) {
                negotiatedMtu = Math.max(23, mtu);
                Log.d(LOG_TAG, "BLE MTU negotiated=" + negotiatedMtu);
            } else {
                Log.d(LOG_TAG, "BLE MTU request failed status=" + status + "; using MTU 23");
            }
            startServiceDiscovery(gatt);
        }

        private void startServiceDiscovery(BluetoothGatt gatt) {
            if (resolved || serviceDiscoveryStarted) {
                return;
            }
            serviceDiscoveryStarted = true;
            if (!gatt.discoverServices()) {
                reject("Unable to start Bluetooth printer service discovery.", null);
            }
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            Log.d(LOG_TAG, "Services discovered status=" + status);
            if (status != BluetoothGatt.GATT_SUCCESS) {
                reject(
                    "Unable to read Bluetooth printer services (" + describeGattStatus(status) + ").",
                    null
                );
                return;
            }

            BluetoothGattService service = gatt.getService(PRINTER_SERVICE_UUID);
            if (service == null) {
                Log.d(LOG_TAG, "Expected BLE service not found");
                reject("Selected printer does not expose the expected BLE printer service.", null);
                return;
            }

            characteristic = service.getCharacteristic(PRINTER_CHARACTERISTIC_UUID);
            if (characteristic == null) {
                Log.d(LOG_TAG, "Expected BLE characteristic not found");
                reject("Selected printer does not expose the expected BLE printer characteristic.", null);
                return;
            }

            int properties = characteristic.getProperties();
            Log.d(LOG_TAG, "Printer characteristic properties=" + properties);
            writeWithoutResponse =
                (properties & BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0;

            if (!writeWithoutResponse && (properties & BluetoothGattCharacteristic.PROPERTY_WRITE) == 0) {
                reject("Selected printer BLE characteristic is not writable.", null);
                return;
            }

            Log.d(
                LOG_TAG,
                "BLE transfer profile bytes=" + bytes.length +
                " requestedChunk=" + requestedChunkSize +
                " activeChunk=" + getActiveChunkSize() +
                " delayMs=" + writeDelayMs +
                " timeoutMs=" + timeoutMs +
                " mtu=" + negotiatedMtu +
                " noResponse=" + writeWithoutResponse
            );

            writeNextChunk();
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, int status) {
            Log.d(LOG_TAG, "Characteristic write status=" + status + " offset=" + offset);
            if (status != BluetoothGatt.GATT_SUCCESS) {
                reject("Bluetooth printer write failed (" + describeGattStatus(status) + ").", null);
                return;
            }

            if (!writeWithoutResponse) {
                writeNextChunk();
            }
        }

        private synchronized void writeNextChunk() {
            if (resolved || draining) return;
            if (offset >= bytes.length) {
                long completedAtMs = System.currentTimeMillis();
                long firstWriteDelayMs = firstWriteAtMs > 0 ? firstWriteAtMs - startedAtMs : -1;
                Log.d(
                    LOG_TAG,
                    "Print payload sent bytes=" + bytes.length +
                    " writes=" + writeCount +
                    " mtu=" + negotiatedMtu +
                    " chunk=" + getActiveChunkSize() +
                    " firstWriteMs=" + firstWriteDelayMs +
                    " totalMs=" + (completedAtMs - startedAtMs) +
                    " reconnects=" + reconnectAttempt
                );
                draining = true;
                handler.postDelayed(this::finishSuccess, POST_WRITE_DRAIN_DELAY_MS);
                return;
            }

            int activeChunkSize = getActiveChunkSize();
            int length = Math.min(activeChunkSize, bytes.length - offset);
            byte[] chunk = new byte[length];
            System.arraycopy(bytes, offset, chunk, 0, length);
            offset += length;

            characteristic.setWriteType(
                writeWithoutResponse
                    ? BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
                    : BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
            );
            characteristic.setValue(chunk);
            if (firstWriteAtMs == 0) {
                firstWriteAtMs = System.currentTimeMillis();
            }
            writeCount++;
            boolean started = gatt.writeCharacteristic(characteristic);
            if (!started) {
                reject("Unable to send data to the Bluetooth printer.", null);
                return;
            }

            if (writeWithoutResponse) {
                handler.postDelayed(this::writeNextChunk, writeDelayMs);
            }
        }

        private int getActiveChunkSize() {
            int mtuPayload = Math.max(20, negotiatedMtu - 3);
            return Math.min(requestedChunkSize, mtuPayload);
        }

        private synchronized void finishSuccess() {
            if (resolved) return;
            resolved = true;
            JSObject result = new JSObject();
            result.put("printed", true);
            call.resolve(result);
            finished.countDown();
        }

        private synchronized void reject(String message, Exception error) {
            if (resolved) {
                return;
            }

            resolved = true;
            handler.removeCallbacksAndMessages(null);
            if (offset > 0) {
                call.reject(message + " Delivery is uncertain; check the printer before reprinting.", "PRINT_DELIVERY_UNKNOWN", error);
            } else if (error == null) {
                call.reject(message);
            } else {
                call.reject(message, error);
            }
            finished.countDown();
        }
    }
}
