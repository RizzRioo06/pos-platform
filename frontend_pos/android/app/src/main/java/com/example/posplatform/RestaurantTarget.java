package com.example.posplatform;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

enum RestaurantTarget {
    RESTAURANT_1(BuildConfig.POS_SHOP_LABEL, 5281, BuildConfig.POS_ADMIN_URL, BuildConfig.POS_API_URL),
    RESTAURANT_2(BuildConfig.POS_SECONDARY_SHOP_LABEL, 5282, BuildConfig.POS_SECONDARY_ADMIN_URL, BuildConfig.POS_SECONDARY_API_URL);

    private static final String SELECTOR_PREFS = "local_restaurant_selector";
    private static final String SELECTION = "restaurant";
    private static final String INTENT_RESTAURANT = "localRestaurant";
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
        return scoped;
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
