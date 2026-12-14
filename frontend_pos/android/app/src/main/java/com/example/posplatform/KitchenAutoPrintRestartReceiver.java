package com.example.posplatform;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

public class KitchenAutoPrintRestartReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (!RestaurantTarget.acceptsIntent(context, intent) ||
            !KitchenPrintPrefs.get(context).getBoolean(KitchenPrintPrefs.PREF_ENABLED, false)) {
            return;
        }

        Intent serviceIntent = RestaurantTarget.scopeIntent(context, new Intent(context, KitchenAutoPrintService.class));
        serviceIntent.setAction(KitchenAutoPrintService.ACTION_START);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(serviceIntent);
        } else {
            context.startService(serviceIntent);
        }
    }
}
