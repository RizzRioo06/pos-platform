package com.example.posplatform;

import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "NativeKitchenPrintService")
public class NativeKitchenPrintServicePlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        String apiBaseUrl = call.getString("apiBaseUrl", "").trim();
        String authToken = call.getString("authToken", "").trim();
        String connectionMode = call.getString("connectionMode", "").trim();

        if (apiBaseUrl.isEmpty() || authToken.isEmpty()) {
            call.reject("Login token and API URL are required.");
            return;
        }
        if (RestaurantTarget.isEnabled()) {
            RestaurantTarget restaurant = RestaurantTarget.selected(getContext());
            if (!restaurant.adminOrigin().equals(getBridge().getServerUrl()) ||
                !restaurant.apiOrigin().equals(apiBaseUrl)) {
                call.reject("The kitchen API must match the selected restaurant.");
                return;
            }
        }

        boolean simulationMode = call.getBoolean("simulationMode", false) || "simulation".equals(connectionMode);
        String bluetoothProfile = call.getString("bluetoothTransportProfile", "AUTO").trim();
        if (!("AUTO".equals(bluetoothProfile) || "BLE_RELIABLE".equals(bluetoothProfile) || "SPP".equals(bluetoothProfile))) {
            call.reject("Invalid Bluetooth transport profile.");
            return;
        }
        String myanmarSpacing = call.getString("myanmarPrintSpacing", "NORMAL").trim();
        if (!("NORMAL".equals(myanmarSpacing) || "COMPACT".equals(myanmarSpacing))) {
            call.reject("Invalid Burmese print spacing.");
            return;
        }
        if (
            !simulationMode &&
            !"bluetooth".equals(connectionMode) &&
            !"usb".equals(connectionMode) &&
            !"network_ip".equals(connectionMode)
        ) {
            call.reject("Background auto-print supports Bluetooth, USB, Network/IP, or simulation printers.");
            return;
        }

        Integer port = call.getInt("port");
        Integer pollSeconds = call.getInt("pollSeconds");
        SharedPreferences prefs = KitchenPrintPrefs.get(getContext());
        String kitchenLanguage;
        try {
            kitchenLanguage = KitchenPrintLanguage.forStart(call.getData().opt("kitchenLanguage"),
                prefs.getString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE, null));
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        boolean saved = prefs
            .edit()
            .putBoolean(KitchenPrintPrefs.PREF_ENABLED, true)
            .putString(KitchenPrintPrefs.PREF_API_BASE_URL, apiBaseUrl)
            .putString(KitchenPrintPrefs.PREF_AUTH_TOKEN, authToken)
            .putString(KitchenPrintPrefs.PREF_SHOP_NAME, call.getString("shopName", "Your shop"))
            .putString(KitchenPrintPrefs.PREF_PRINTER_ID, call.getString("printerId", "kitchen"))
            .putString(KitchenPrintPrefs.PREF_CONNECTION_MODE, connectionMode)
            .putString(KitchenPrintPrefs.PREF_BLUETOOTH_TRANSPORT_PROFILE, bluetoothProfile)
            .putBoolean(KitchenPrintPrefs.PREF_RETRY_BLUETOOTH_AFTER_PARTIAL_FAILURE,
                call.getBoolean("retryBluetoothAfterPartialFailure", false))
            .putString(KitchenPrintPrefs.PREF_MYANMAR_PRINT_SPACING, myanmarSpacing)
            .putString(KitchenPrintPrefs.PREF_PAPER_SIZE, call.getString("paperSize", "80mm"))
            .putString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE, kitchenLanguage)
            .putString(KitchenPrintPrefs.PREF_RECEIPT_LANGUAGE, call.getString("receiptLanguage", "EN"))
            .putString(KitchenPrintPrefs.PREF_IP_ADDRESS, call.getString("ipAddress", ""))
            .putInt(KitchenPrintPrefs.PREF_PORT, port == null ? 9100 : port)
            .putInt(KitchenPrintPrefs.PREF_POLL_SECONDS, pollSeconds == null ? 15 : Math.max(5, pollSeconds))
            .putBoolean(KitchenPrintPrefs.PREF_SIMULATION_MODE, simulationMode)
            .remove(KitchenPrintPrefs.PREF_LAST_ERROR)
            .commit();
        if (!saved) {
            call.reject("Unable to persist background printer settings. Save Printer Settings and try again.");
            return;
        }

        Intent intent = RestaurantTarget.scopeIntent(getContext(), new Intent(getContext(), KitchenAutoPrintService.class));
        intent.setAction(KitchenAutoPrintService.ACTION_START);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(intent);
        } else {
            getContext().startService(intent);
        }

        call.resolve(getStatusObject());
    }

    /** Update future tickets without starting, recovering, clearing, or claiming any jobs. */
    @PluginMethod
    public void configurePrinter(PluginCall call) {
        try {
            KitchenPrintConfiguration.save(KitchenPrintPrefs.get(getContext()), call.getData());
            call.resolve(getStatusObject());
        } catch (Exception error) {
            call.reject(error.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        KitchenPrintPrefs.get(getContext()).edit().putBoolean(KitchenPrintPrefs.PREF_ENABLED, false).apply();
        Intent intent = RestaurantTarget.scopeIntent(getContext(), new Intent(getContext(), KitchenAutoPrintService.class));
        intent.setAction(KitchenAutoPrintService.ACTION_STOP);
        getContext().startService(intent);
        call.resolve(getStatusObject());
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(getStatusObject());
    }

    @PluginMethod
    public void getJobs(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("jobs", KitchenPrintJobStore.getRecent(KitchenPrintPrefs.get(getContext())));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Unable to read kitchen print jobs.", error);
        }
    }

    @PluginMethod
    public void enqueueOrder(PluginCall call) {
        SharedPreferences prefs = KitchenPrintPrefs.get(getContext());
        if (!prefs.getBoolean(KitchenPrintPrefs.PREF_ENABLED, false)) {
            call.reject("Start Android background kitchen auto-print before using the native reprint queue.");
            return;
        }

        JSObject orderObject = call.getObject("order");
        if (orderObject == null) {
            call.reject("Order payload is required for reprint.");
            return;
        }

        try {
            boolean manual = call.getBoolean("manual", true);
            JSONObject job = KitchenPrintJobStore.enqueue(
                prefs,
                new JSONObject(orderObject.toString()),
                manual
            );
            requestQueueProcessing();
            JSObject result = new JSObject();
            result.put("job", job);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Unable to queue kitchen reprint.", error);
        }
    }

    private void requestQueueProcessing() {
        Intent intent = RestaurantTarget.scopeIntent(getContext(), new Intent(getContext(), KitchenAutoPrintService.class));
        intent.setAction(KitchenAutoPrintService.ACTION_PROCESS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(intent);
        } else {
            getContext().startService(intent);
        }
    }

    private JSObject getStatusObject() {
        SharedPreferences prefs = KitchenPrintPrefs.get(getContext());
        JSObject result = new JSObject();
        result.put("enabled", prefs.getBoolean(KitchenPrintPrefs.PREF_ENABLED, false));
        result.put("running", KitchenAutoPrintService.isRunning());
        result.put("connectionMode", prefs.getString(KitchenPrintPrefs.PREF_CONNECTION_MODE, ""));
        result.put("bluetoothTransportProfile", prefs.getString(KitchenPrintPrefs.PREF_BLUETOOTH_TRANSPORT_PROFILE, "AUTO"));
        result.put("retryBluetoothAfterPartialFailure", prefs.getBoolean(KitchenPrintPrefs.PREF_RETRY_BLUETOOTH_AFTER_PARTIAL_FAILURE, false));
        result.put("myanmarPrintSpacing", prefs.getString(KitchenPrintPrefs.PREF_MYANMAR_PRINT_SPACING, "NORMAL"));
        result.put("simulationMode", prefs.getBoolean(KitchenPrintPrefs.PREF_SIMULATION_MODE, false));
        result.put("lastError", prefs.getString(KitchenPrintPrefs.PREF_LAST_ERROR, ""));
        result.put("lastPrintedAt", prefs.getLong(KitchenPrintPrefs.PREF_LAST_PRINTED_AT, 0));
        result.put("kitchenLanguage", prefs.getString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE, "EN"));
        result.put("kitchenLanguageConfigured", prefs.contains(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE));
        result.put("receiptLanguage", prefs.getString(KitchenPrintPrefs.PREF_RECEIPT_LANGUAGE, "EN"));
        result.put("printingRevision", "burmese-kitchen-v2");
        try {
            android.content.pm.PackageInfo info = getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            result.put("appVersion", info.versionName);
            result.put("appVersionCode", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode() : info.versionCode);
        } catch (Exception ignored) {}
        try {
            JSONArray jobs = KitchenPrintJobStore.getRecent(prefs);
            result.put("jobs", jobs);
        } catch (Exception ignored) {
            result.put("jobs", new JSONArray());
        }
        return result;
    }
}
