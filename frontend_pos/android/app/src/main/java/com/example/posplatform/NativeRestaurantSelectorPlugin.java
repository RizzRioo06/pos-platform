package com.example.posplatform;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeRestaurantSelector")
public class NativeRestaurantSelectorPlugin extends Plugin {
    @PluginMethod
    public void getRestaurant(PluginCall call) {
        if (!(getActivity() instanceof MainActivity activity)) {
            call.reject("Restaurant selection is unavailable.");
            return;
        }
        JSObject result = new JSObject();
        result.put("label", activity.restaurant.label);
        call.resolve(result);
    }

    @PluginMethod
    public void openPicker(PluginCall call) {
        if (!(getActivity() instanceof MainActivity activity)) {
            call.reject("Restaurant selection is unavailable.");
            return;
        }
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) {
                call.reject("Restaurant selection is unavailable.");
                return;
            }
            activity.showRestaurantSelector();
            call.resolve();
        });
    }
}
