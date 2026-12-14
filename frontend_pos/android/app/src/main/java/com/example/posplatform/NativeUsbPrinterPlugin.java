package com.example.posplatform;

import com.example.posplatform.printing.PrinterAccess;
import com.example.posplatform.printing.UsbTransfer;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NativeUsbPrinter")
public class NativeUsbPrinterPlugin extends Plugin {

    private static final String PREFS_NAME = "pos_platform_native_usb_printer";
    private static final String PREF_DEVICE_NAME = "deviceName";
    private static final String PREF_NAME = "name";
    private static final String PREF_VENDOR_ID = "vendorId";
    private static final String PREF_PRODUCT_ID = "productId";
    private static final String ACTION_USB_PERMISSION = "com.example.posplatform.USB_PERMISSION";
    private static final int CHUNK_SIZE = 4096;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void findDevices(PluginCall call) {
        JSArray devices = new JSArray();
        for (UsbDevice device : getUsbManager().getDeviceList().values()) {
            devices.put(buildDeviceObject(device));
        }

        JSObject result = new JSObject();
        result.put("devices", devices);
        call.resolve(result);
    }

    @PluginMethod
    public void selectDevice(PluginCall call) {
        String deviceName = call.getString("deviceName", "").trim();
        String name = call.getString("name", "").trim();
        Integer vendorId = call.getInt("vendorId");
        Integer productId = call.getInt("productId");

        if (deviceName.isEmpty() || vendorId == null || productId == null) {
            call.reject("USB device name, vendor ID, and product ID are required.");
            return;
        }

        getPrefs()
            .edit()
            .putString(PREF_DEVICE_NAME, deviceName)
            .putString(PREF_NAME, name)
            .putInt(PREF_VENDOR_ID, vendorId)
            .putInt(PREF_PRODUCT_ID, productId)
            .apply();

        JSObject result = new JSObject();
        result.put("deviceName", deviceName);
        result.put("name", name);
        result.put("vendorId", vendorId);
        result.put("productId", productId);
        call.resolve(result);
    }

    @PluginMethod
    public void getSelectedDevice(PluginCall call) {
        JSObject result = new JSObject();
        String deviceName = getPrefs().getString(PREF_DEVICE_NAME, "");
        result.put("deviceName", deviceName);
        result.put("name", getPrefs().getString(PREF_NAME, ""));
        result.put("vendorId", getPrefs().getInt(PREF_VENDOR_ID, 0));
        result.put("productId", getPrefs().getInt(PREF_PRODUCT_ID, 0));
        result.put("selected", !deviceName.isEmpty());
        call.resolve(result);
    }

    @PluginMethod
    public void print(PluginCall call) {
        String base64 = call.getString("base64", "");
        String savedDeviceName = getPrefs().getString(PREF_DEVICE_NAME, "");
        if (savedDeviceName.isEmpty()) {
            call.reject("No USB printer selected. Choose a USB printer in Settings first.");
            return;
        }

        UsbDevice device = getUsbManager().getDeviceList().get(savedDeviceName);
        if (device == null) {
            call.reject("Saved USB printer is not connected. Plug in the printer and try again.");
            return;
        }

        if (!getUsbManager().hasPermission(device)) {
            requestUsbPermission(device);
            call.reject("USB printer permission requested. Allow it, then tap Test Print again.");
            return;
        }

        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            call.reject("Invalid USB print payload.", error);
            return;
        }

        executor.submit(() -> printToDevice(call, device, bytes));
    }

    private void printToDevice(PluginCall call, UsbDevice device, byte[] bytes) {
        try {
            PrinterAccess.run("usb", () -> printToDeviceUnlocked(call, device, bytes));
        } catch (Exception error) {
            call.reject("Printer operation failed: " + error.getMessage(), error);
        }
    }

    private void printToDeviceUnlocked(PluginCall call, UsbDevice device, byte[] bytes) throws Exception {
        UsbInterface usbInterface = null;
        UsbEndpoint outEndpoint = null;

        for (int interfaceIndex = 0; interfaceIndex < device.getInterfaceCount(); interfaceIndex++) {
            UsbInterface candidateInterface = device.getInterface(interfaceIndex);
            for (int endpointIndex = 0; endpointIndex < candidateInterface.getEndpointCount(); endpointIndex++) {
                UsbEndpoint candidateEndpoint = candidateInterface.getEndpoint(endpointIndex);
                if (candidateEndpoint.getDirection() == android.hardware.usb.UsbConstants.USB_DIR_OUT) {
                    usbInterface = candidateInterface;
                    outEndpoint = candidateEndpoint;
                    break;
                }
            }
            if (outEndpoint != null) {
                break;
            }
        }

        if (usbInterface == null || outEndpoint == null) {
            call.reject("No writable USB endpoint was found for this printer.");
            return;
        }

        UsbDeviceConnection connection = getUsbManager().openDevice(device);
        if (connection == null) {
            call.reject("Unable to open USB printer connection.");
            return;
        }

        try {
            if (!connection.claimInterface(usbInterface, true)) {
                call.reject("Unable to claim USB printer interface.");
                return;
            }

            final UsbEndpoint endpoint = outEndpoint;
            UsbTransfer.writeFully(bytes, CHUNK_SIZE,
                (data, offset, length) -> connection.bulkTransfer(endpoint, data, offset, length, 5000));

            JSObject result = new JSObject();
            result.put("printed", true);
            call.resolve(result);
        } finally {
            try {
                connection.releaseInterface(usbInterface);
            } catch (Exception ignored) {}
            connection.close();
        }
    }

    private UsbManager getUsbManager() {
        return (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
    }

    private SharedPreferences getPrefs() {
        return RestaurantTarget.printerPrefs(getContext(), PREFS_NAME);
    }

    private void requestUsbPermission(UsbDevice device) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Intent permissionIntentAction = new Intent(ACTION_USB_PERMISSION).setPackage(getContext().getPackageName());

        PendingIntent permissionIntent = PendingIntent.getBroadcast(
            getContext(),
            0,
            permissionIntentAction,
            flags
        );
        getUsbManager().requestPermission(device, permissionIntent);
    }

    private JSObject buildDeviceObject(UsbDevice device) {
        JSObject item = new JSObject();
        String productName = Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP ? device.getProductName() : null;
        String displayName =
            productName == null || productName.trim().isEmpty() ? device.getDeviceName() : productName.trim();
        item.put("deviceName", device.getDeviceName());
        item.put("name", displayName);
        item.put("vendorId", device.getVendorId());
        item.put("productId", device.getProductId());
        return item;
    }
}
