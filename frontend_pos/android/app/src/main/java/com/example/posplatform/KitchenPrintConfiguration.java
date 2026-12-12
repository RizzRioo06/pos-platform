package com.example.posplatform;

import android.content.SharedPreferences;
import org.json.JSONObject;

public final class KitchenPrintConfiguration {
    private KitchenPrintConfiguration() {}

    public static void save(SharedPreferences prefs, JSONObject options) throws Exception {
        String language = KitchenPrintLanguage.normalize(options.opt("kitchenLanguage"));
        String receiptLanguage = KitchenPrintLanguage.normalize(options.opt("receiptLanguage"));
        if (language == null || receiptLanguage == null) throw new IllegalArgumentException(
            "Select EN or MM for kitchen and receipt languages before saving Printer Settings.");
        String mode = options.optString("connectionMode", "");
        String bluetoothProfile = options.optString("bluetoothTransportProfile", "AUTO");
        String previousBluetoothProfile = prefs.getString(KitchenPrintPrefs.PREF_BLUETOOTH_TRANSPORT_PROFILE, "AUTO");
        boolean retryAfterPartial = options.optBoolean("retryBluetoothAfterPartialFailure", false);
        String myanmarSpacing = options.optString("myanmarPrintSpacing", "NORMAL");
        if (!("NORMAL".equals(myanmarSpacing) || "COMPACT".equals(myanmarSpacing))) {
            throw new IllegalArgumentException("Invalid Burmese print spacing.");
        }
        if (!("AUTO".equals(bluetoothProfile) || "BLE_RELIABLE".equals(bluetoothProfile) || "SPP".equals(bluetoothProfile))) {
            throw new IllegalArgumentException("Invalid Bluetooth transport profile.");
        }
        // Browser/medium-app selections may be saved while the independent native service runs.
        boolean nativeMode = "bluetooth".equals(mode) || "usb".equals(mode) ||
            "network_ip".equals(mode) || "simulation".equals(mode);
        SharedPreferences.Editor editor = prefs.edit()
            .putString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE, language)
            .putString(KitchenPrintPrefs.PREF_RECEIPT_LANGUAGE, receiptLanguage)
            .putString(KitchenPrintPrefs.PREF_BLUETOOTH_TRANSPORT_PROFILE, bluetoothProfile)
            .putBoolean(KitchenPrintPrefs.PREF_RETRY_BLUETOOTH_AFTER_PARTIAL_FAILURE, retryAfterPartial);
        editor.putString(KitchenPrintPrefs.PREF_MYANMAR_PRINT_SPACING, myanmarSpacing);
        if (!previousBluetoothProfile.equals(bluetoothProfile)) {
            // Do not leave a BLE error from the previous profile looking like a failure of SPP.
            editor.remove(KitchenPrintPrefs.PREF_LAST_ERROR);
        }
        if (nativeMode) {
            String paper = options.optString("paperSize", "");
            int port = options.optInt("port", 9100);
            String ip = options.optString("ipAddress", "").trim();
            if (!("58mm".equals(paper) || "80mm".equals(paper)) ||
                ("network_ip".equals(mode) && (ip.isEmpty() || port < 1 || port > 65535))) {
                throw new IllegalArgumentException("Invalid native printer paper size or network address/port.");
            }
            editor.putString(KitchenPrintPrefs.PREF_CONNECTION_MODE, mode)
                .putString(KitchenPrintPrefs.PREF_PAPER_SIZE, paper)
                .putString(KitchenPrintPrefs.PREF_IP_ADDRESS, ip)
                .putInt(KitchenPrintPrefs.PREF_PORT, port)
                .putBoolean(KitchenPrintPrefs.PREF_SIMULATION_MODE, "simulation".equals(mode));
        }
        if (!editor.commit()) throw new Exception("Unable to save native printer settings. Try saving again.");
    }
}
