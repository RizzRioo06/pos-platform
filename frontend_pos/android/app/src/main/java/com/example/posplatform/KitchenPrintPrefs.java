package com.example.posplatform;

import android.content.Context;
import android.content.SharedPreferences;

public final class KitchenPrintPrefs {
    public static final String PREFS_NAME = "pos_platform_kitchen_background_print";
    public static final String PREF_ENABLED = "enabled";
    public static final String PREF_API_BASE_URL = "apiBaseUrl";
    public static final String PREF_AUTH_TOKEN = "authToken";
    public static final String PREF_SHOP_NAME = "shopName";
    public static final String PREF_CONNECTION_MODE = "connectionMode";
    public static final String PREF_BLUETOOTH_TRANSPORT_PROFILE = "bluetoothTransportProfile";
    public static final String PREF_RETRY_BLUETOOTH_AFTER_PARTIAL_FAILURE = "retryBluetoothAfterPartialFailure";
    public static final String PREF_MYANMAR_PRINT_SPACING = "myanmarPrintSpacing";
    public static final String PREF_PAPER_SIZE = "paperSize";
    public static final String PREF_IP_ADDRESS = "ipAddress";
    public static final String PREF_PORT = "port";
    public static final String PREF_POLL_SECONDS = "pollSeconds";
    public static final String PREF_SEEN_ORDER_IDS = "seenOrderIds";
    public static final String PREF_QUEUE_INITIALIZED = "queueInitialized";
    public static final String PREF_LAST_ERROR = "lastError";
    public static final String PREF_LAST_PRINTED_AT = "lastPrintedAt";
    public static final String PREF_KITCHEN_LANGUAGE = "kitchenLanguage";
    public static final String PREF_RECEIPT_LANGUAGE = "receiptLanguage";
    public static final String PREF_PRINT_JOBS = "printJobs";
    public static final String PREF_PRINTER_ID = "printerId";
    public static final String PREF_SIMULATION_MODE = "simulationMode";

    private KitchenPrintPrefs() {}

    public static SharedPreferences get(Context context) {
        return RestaurantTarget.printerPrefs(context, PREFS_NAME);
    }
}
