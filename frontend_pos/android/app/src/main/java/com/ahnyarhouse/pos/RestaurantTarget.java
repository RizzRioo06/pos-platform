package com.ahnyarhouse.pos;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.util.Map;
import java.util.Set;

enum RestaurantTarget {
    RESTAURANT_1("Shop 1", 5281, BuildConfig.POS_ADMIN_URL, BuildConfig.POS_API_URL),
    RESTAURANT_2("Shop 2", 5282, BuildConfig.POS_SECONDARY_ADMIN_URL, BuildConfig.POS_SECONDARY_API_URL);

    private static final String SELECTOR_PREFS = "local_restaurant_selector";
    private static final String SELECTION = "restaurant";
    private static final String INTENT_RESTAURANT = "localRestaurant";
    private static final String LEGACY_PRINTER_MIGRATED = "legacyMfuPrinterMigrated";
    final String label;
    private final int localPort;
    private final String liveAdminOrigin;
    private final String liveApiOrigin;

    RestaurantTarget(String label, int localPort, String liveAdminOrigin, String liveApiOrigin) {
        this.label = label;
        this.localPort = localPort;
        this.liveAdminOrigin = liveAdminOrigin;
        this.liveApiOrigin = liveApiOrigin;
    }

    static boolean isEnabled() {
        return usesLiveSites() || !BuildConfig.LOCAL_POS_HOST.isEmpty();
    }

    private static boolean usesLiveSites() {
        return BuildConfig.LIVE_POS_TEST || BuildConfig.PRODUCTION_POS;
    }

    static RestaurantTarget selected(Context context) {
        String selection = selectorPrefs(context).getString(SELECTION, "");
        return RESTAURANT_2.name().equals(selection) && (!usesLiveSites() || !RESTAURANT_2.liveAdminOrigin.isEmpty()) ? RESTAURANT_2 : RESTAURANT_1;
    }

    static RestaurantTarget[] available() {
        return java.util.Arrays.stream(values()).filter(target -> !usesLiveSites() || !target.liveAdminOrigin.isEmpty()).toArray(RestaurantTarget[]::new);
    }

    boolean select(Context context) {
        return selectorPrefs(context).edit().putString(SELECTION, name()).commit();
    }

    String adminOrigin() {
        return usesLiveSites() ? liveAdminOrigin : localOrigin();
    }

    String apiOrigin() {
        return usesLiveSites() ? liveApiOrigin : localOrigin();
    }

    private String localOrigin() {
        return "http://" + BuildConfig.LOCAL_POS_HOST + ":" + localPort;
    }

    static synchronized SharedPreferences printerPrefs(Context context, String name) {
        if (!isEnabled()) return context.getSharedPreferences(name, Context.MODE_PRIVATE);

        RestaurantTarget target = forContext(context);
        SharedPreferences scoped = context.getSharedPreferences(name + "_" + target.name(), Context.MODE_PRIVATE);
        if (BuildConfig.PRODUCTION_POS && target == RESTAURANT_1 && scoped.getAll().isEmpty()) {
            migrateMfuPrinterPreferences(context.getSharedPreferences(name, Context.MODE_PRIVATE), scoped, name);
        }
        return scoped;
    }

    @SuppressWarnings("unchecked") // SharedPreferences only stores sets of strings.
    private static void migrateMfuPrinterPreferences(SharedPreferences legacy, SharedPreferences scoped, String name) {
        SharedPreferences.Editor edit = scoped.edit().putBoolean(LEGACY_PRINTER_MIGRATED, true);
        boolean kitchen = KitchenPrintPrefs.PREFS_NAME.equals(name);
        boolean confirmsMfu = RESTAURANT_1.liveApiOrigin.equals(legacy.getString(KitchenPrintPrefs.PREF_API_BASE_URL, ""));
        for (Map.Entry<String, ?> entry : legacy.getAll().entrySet()) {
            String key = entry.getKey();
            if (kitchen && (KitchenPrintPrefs.PREF_AUTH_TOKEN.equals(key) || KitchenPrintPrefs.PREF_ENABLED.equals(key))) {
                continue;
            }
            if (kitchen && !confirmsMfu && (KitchenPrintPrefs.PREF_API_BASE_URL.equals(key) ||
                KitchenPrintPrefs.PREF_PRINT_JOBS.equals(key) || KitchenPrintPrefs.PREF_SEEN_ORDER_IDS.equals(key) ||
                KitchenPrintPrefs.PREF_QUEUE_INITIALIZED.equals(key))) {
                continue;
            }
            Object value = entry.getValue();
            if (value instanceof String text) edit.putString(key, text);
            else if (value instanceof Boolean flag) edit.putBoolean(key, flag);
            else if (value instanceof Integer number) edit.putInt(key, number);
            else if (value instanceof Long number) edit.putLong(key, number);
            else if (value instanceof Float number) edit.putFloat(key, number);
            else if (value instanceof Set<?> values) edit.putStringSet(key, (Set<String>) values);
        }
        edit.commit();
    }

    static Intent scopeIntent(Context context, Intent intent) {
        if (isEnabled()) intent.putExtra(INTENT_RESTAURANT, forContext(context).name());
        return intent;
    }

    static boolean acceptsIntent(Context context, Intent intent) {
        return !isEnabled() || intent == null ||
            selected(context).name().equals(intent.getStringExtra(INTENT_RESTAURANT));
    }

    private static RestaurantTarget forContext(Context context) {
        return context instanceof MainActivity activity ? activity.restaurant : selected(context);
    }

    private static SharedPreferences selectorPrefs(Context context) {
        return context.getSharedPreferences(SELECTOR_PREFS, Context.MODE_PRIVATE);
    }
}
