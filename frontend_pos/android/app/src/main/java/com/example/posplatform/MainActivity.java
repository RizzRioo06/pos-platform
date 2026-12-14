package com.example.posplatform;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.appcompat.app.AlertDialog;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;
import java.util.Collections;
import java.util.Locale;
import java.util.UUID;

public class MainActivity extends BridgeActivity {
    RestaurantTarget restaurant;
    private AlertDialog restaurantDialog;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        boolean hasSelector = RestaurantTarget.isEnabled();
        restaurant = RestaurantTarget.selected(this);
        if (hasSelector) {
            config = new CapConfig.Builder(this).setServerUrl(restaurant.adminOrigin()).create();
            registerPlugin(NativeRestaurantSelectorPlugin.class);
        }
        registerPlugin(NativeBluetoothPrinterPlugin.class);
        registerPlugin(NativeDocumentPrinterPlugin.class);
        registerPlugin(NativeFileDownloadPlugin.class);
        registerPlugin(NativeKitchenPrintServicePlugin.class);
        registerPlugin(NativeNetworkPrinterPlugin.class);
        registerPlugin(NativeUsbPrinterPlugin.class);
        super.onCreate(hasSelector ? null : savedInstanceState);
    }

    @Override
    protected void load() {
        if (BuildConfig.LIVE_POS_TEST && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
            String sessionMarker = "pos_live_test_" + UUID.randomUUID();
            // Clear the selected site's login on the first load of this WebView,
            // while keeping that site's saved printer and display preferences.
            String clearLogin = String.format(Locale.ROOT, """
                if (window === window.top && !sessionStorage.getItem('%s')) {
                    Object.keys(localStorage).filter(key => key === 'pos_auth_token' || (key.startsWith('pos.') && key.endsWith('.authToken'))).forEach(key => localStorage.removeItem(key));
                    sessionStorage.setItem('%s', '1');
                }
                """, sessionMarker, sessionMarker);
            WebViewCompat.addDocumentStartJavaScript(webView, clearLogin, Collections.singleton(restaurant.adminOrigin()));
        }
        super.load();
    }

    void showRestaurantSelector() {
        if (restaurantDialog != null || isFinishing() || isDestroyed()) return;

        RestaurantTarget[] targets = RestaurantTarget.available();
        String[] labels = new String[targets.length];
        for (int index = 0; index < targets.length; index++) {
            labels[index] = targets[index].label;
        }

        restaurantDialog = new AlertDialog.Builder(this)
            .setTitle("Switch restaurant")
            .setSingleChoiceItems(labels, restaurant.ordinal(), (dialog, which) -> {
                dialog.dismiss();
                switchRestaurant(targets[which]);
            })
            .setNegativeButton("Cancel", null)
            .create();
        restaurantDialog.setOnDismissListener(dialog -> restaurantDialog = null);
        restaurantDialog.show();
    }

    @Override
    public void onDestroy() {
        if (restaurantDialog != null) restaurantDialog.dismiss();
        super.onDestroy();
    }

    private void switchRestaurant(RestaurantTarget next) {
        if (restaurant == next) return;
        if (!KitchenAutoPrintService.pauseForRestaurantSwitch(this)) {
            new AlertDialog.Builder(this)
                .setMessage("Could not pause kitchen printing. Wait for any active batch to finish and try again.")
                .setPositiveButton("OK", null)
                .show();
            return;
        }
        if (next.select(this)) {
            recreate();
        } else {
            new AlertDialog.Builder(this)
                .setMessage("Could not save the restaurant selection. Try again.")
                .setPositiveButton("OK", null)
                .show();
        }
    }
}
