package com.example.posplatform;

import com.example.posplatform.printing.PrinterWriteException;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;

public class KitchenAutoPrintService extends Service {
    public static final String ACTION_START = "com.example.posplatform.KITCHEN_PRINT_START";
    public static final String ACTION_STOP = "com.example.posplatform.KITCHEN_PRINT_STOP";
    public static final String ACTION_PROCESS = "com.example.posplatform.KITCHEN_PRINT_PROCESS";
    private static final String CHANNEL_ID = "kitchen_auto_print";
    private static final int NOTIFICATION_ID = 2405;
    private static final String LOG_TAG = "KitchenAutoPrint";
    private static volatile boolean running = false;
    private static final AtomicInteger scopedPolls = new AtomicInteger();

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean polling = false;
    private volatile boolean pollInFlight = false;
    private volatile int consecutivePollFailures = 0;
    private boolean stoppedByUser = false;
    private boolean recoveredQueue = false;
    private SharedPreferences scopedPreferences;

    public static boolean isRunning() {
        return running;
    }

    static boolean pauseForRestaurantSwitch(Context context) {
        if (scopedPolls.get() > 0) return false;
        boolean saved = KitchenPrintPrefs.get(context).edit()
            .putBoolean(KitchenPrintPrefs.PREF_ENABLED, false)
            .remove(KitchenPrintPrefs.PREF_AUTH_TOKEN)
            .commit();
        if (!saved) return false;
        context.stopService(new Intent(context, KitchenAutoPrintService.class));
        return true;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (RestaurantTarget.isEnabled()) scopedPreferences = KitchenPrintPrefs.get(this);
    }

    private final Runnable pollRunnable = new Runnable() {
        @Override
        public void run() {
            if (!polling) return;
            if (pollInFlight) return;
            pollInFlight = true;
            if (scopedPreferences != null) scopedPolls.incrementAndGet();
            executor.submit(() -> {
                try {
                    pollAndPrint();
                    consecutivePollFailures = 0;
                } catch (Exception error) {
                    consecutivePollFailures = Math.min(consecutivePollFailures + 1, 4);
                    saveLastError(error.getMessage());
                    Log.e(LOG_TAG, "Poll failed", error);
                } finally {
                    pollInFlight = false;
                    if (polling) {
                        long baseDelayMs = Math.max(5, getPrefs().getInt(KitchenPrintPrefs.PREF_POLL_SECONDS, 15)) * 1000L;
                        long delayMs = baseDelayMs * Math.max(1, consecutivePollFailures);
                        handler.postDelayed(
                            pollRunnable,
                            delayMs
                        );
                    }
                    if (scopedPreferences != null) scopedPolls.decrementAndGet();
                }
            });
        }
    };

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!RestaurantTarget.acceptsIntent(this, intent)) {
            if (!running) stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stoppedByUser = true;
            stopService();
            return START_NOT_STICKY;
        }

        if (scopedPreferences != null && !getPrefs().getBoolean(KitchenPrintPrefs.PREF_ENABLED, false)) {
            if (!running) stopSelf(startId);
            return START_NOT_STICKY;
        }

        if (intent != null && ACTION_PROCESS.equals(intent.getAction())) {
            recoverQueueOnce();
            running = true;
            startForeground(NOTIFICATION_ID, buildNotification("Kitchen print queue is processing"));
            polling = true;
            handler.removeCallbacks(pollRunnable);
            handler.post(pollRunnable);
            return START_STICKY;
        }

        stoppedByUser = false;
        running = true;
        startForeground(NOTIFICATION_ID, buildNotification("Kitchen auto-print is active"));
        getPrefs().edit().putBoolean(KitchenPrintPrefs.PREF_ENABLED, true).apply();
        recoverQueueOnce();
        startPolling();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        polling = false;
        running = false;
        handler.removeCallbacks(pollRunnable);
        if (!stoppedByUser && getPrefs().getBoolean(KitchenPrintPrefs.PREF_ENABLED, false)) {
            scheduleRestart();
        }
        if (scopedPreferences == null) executor.shutdownNow();
        else executor.shutdown();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startPolling() {
        if (polling) return;
        polling = true;
        handler.post(pollRunnable);
    }

    private void recoverQueueOnce() {
        // Recovery is for a new service instance, never a live reconfiguration.
        if (recoveredQueue) return;
        recoveredQueue = true;
        try {
            KitchenPrintJobStore.recoverInterrupted(getPrefs());
        } catch (Exception error) {
            saveLastError(error.getMessage());
        }
    }

    private void stopService() {
        polling = false;
        running = false;
        handler.removeCallbacks(pollRunnable);
        getPrefs().edit().putBoolean(KitchenPrintPrefs.PREF_ENABLED, false).apply();
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (getPrefs().getBoolean(KitchenPrintPrefs.PREF_ENABLED, false)) {
            scheduleRestart();
        }
        super.onTaskRemoved(rootIntent);
    }

    private void pollAndPrint() throws Exception {
        SharedPreferences prefs = getPrefs();
        String apiBaseUrl = prefs.getString(KitchenPrintPrefs.PREF_API_BASE_URL, "");
        String token = prefs.getString(KitchenPrintPrefs.PREF_AUTH_TOKEN, "");
        if (apiBaseUrl.isEmpty() || token.isEmpty()) {
            throw new Exception("API URL or login token is missing. Start background auto-print again from Settings.");
        }

        retryPendingAcks(apiBaseUrl, token, prefs);
        JSONArray printJobs = claimPrintJobs(apiBaseUrl, token, prefs);
        for (int index = 0; index < printJobs.length(); index++) {
            JSONObject printJob = printJobs.optJSONObject(index);
            if (printJob == null) continue;
            JSONObject localJob = KitchenPrintJobStore.enqueuePrintJob(prefs, printJob);
            String backendStatus = printJob.optString("status", "");
            if ("DISPATCHED".equals(backendStatus)) {
                acknowledgePrintJob(apiBaseUrl, token, localJob, "RECEIVED", null, null);
            }
        }

        Set<String> nextSeenIds = loadSeenIds(prefs);
        processQueue(apiBaseUrl, token, prefs, nextSeenIds);
        prefs
            .edit()
            .putString(KitchenPrintPrefs.PREF_SEEN_ORDER_IDS, serializeSeenIds(nextSeenIds))
            .putBoolean(KitchenPrintPrefs.PREF_QUEUE_INITIALIZED, true)
            .apply();
    }

    private void processQueue(String apiBaseUrl, String token, SharedPreferences prefs, Set<String> seenIds) throws Exception {
        while (true) {
            JSONObject job = KitchenPrintJobStore.claimNext(prefs);
            if (job == null) return;

            String jobId = job.optString("id", "");
            String backendPrintJobId = job.optString("backendPrintJobId", "");
            String orderId = job.optString("orderId", "");
            JSONObject payload = job.optJSONObject("payload");
            if (payload == null) payload = job.optJSONObject("order");
            if (payload == null) {
                KitchenPrintJobStore.markFailed(prefs, jobId, "Stored print job has no payload.");
                continue;
            }

            // A settings save affects subsequent tickets, not a ticket already in flight.
            JSONObject config = new JSONObject(prefs.getAll());
            String mode = config.optString(KitchenPrintPrefs.PREF_CONNECTION_MODE, "bluetooth");
            String myanmarPrintSpacing = config.optString(KitchenPrintPrefs.PREF_MYANMAR_PRINT_SPACING, "NORMAL");
            String phase = "payload";
            boolean physicalPrintCompleted = false;
            try {
                String paperSize = getPayloadString(
                    payload,
                    "paperSize",
                    config.optString(KitchenPrintPrefs.PREF_PAPER_SIZE, "80mm")
                );
                String printType = job.optString("printType", "KITCHEN");
                byte[] bytes;
                String effectiveLanguage;
                String languageSource;
                if ("RECEIPT".equals(printType)) {
                    String receiptLanguage = getPayloadString(
                        payload,
                        "receiptLanguage",
                        config.optString(KitchenPrintPrefs.PREF_RECEIPT_LANGUAGE, "EN")
                    );
                    effectiveLanguage = receiptLanguage;
                    languageSource = payload.has("receiptLanguage") ? "job" : "native";
                    bytes = EscPosTicketBuilder.buildPaymentReceiptBytes(
                        getApplicationContext(),
                        payload,
                        paperSize,
                        receiptLanguage,
                        "COMPACT".equals(myanmarPrintSpacing)
                    );
                } else if ("DELIVERY_SLIP".equals(printType)) {
                    String kitchenLanguage = KitchenPrintLanguage.resolve(payload,
                        config.has(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE)
                            ? config.optString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE) : null);
                    effectiveLanguage = kitchenLanguage;
                    languageSource = payload.has("kitchenLanguage") && !payload.isNull("kitchenLanguage") ? "job" : "native";
                    bytes = EscPosTicketBuilder.buildDeliverySlipBytes(
                        getApplicationContext(),
                        payload,
                        paperSize,
                        kitchenLanguage,
                        "COMPACT".equals(myanmarPrintSpacing)
                    );
                } else {
                    JSONObject kitchenOrder = resolveKitchenPayload(payload);
                    if (payload.optBoolean("demoMode", false)) kitchenOrder.put("demoMode", true);
                    String kitchenLanguage = KitchenPrintLanguage.resolve(payload,
                        config.has(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE)
                            ? config.optString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE) : null);
                    effectiveLanguage = kitchenLanguage;
                    languageSource = payload.has("kitchenLanguage") && !payload.isNull("kitchenLanguage") ? "job" : "native";
                    bytes = HybridKitchenTicketBuilder.build(
                        getApplicationContext(),
                        kitchenOrder,
                        paperSize,
                        kitchenLanguage,
                        myanmarPrintSpacing
                    );
                }
                String diagnostics = "printJobId=" + backendPrintJobId + " localJobId=" + jobId +
                    " printType=" + printType + " isReprint=" + payload.optBoolean("isReprint", job.optBoolean("manual", false)) +
                    " effectiveLanguage=" + effectiveLanguage + " languageSource=" + languageSource +
                    " rendering=" + ("MM".equals(effectiveLanguage) ? "hybrid-raster" : "escpos-text") +
                    " attempt=" + job.optInt("attempts", 0);
                Log.i(LOG_TAG, "Ticket prepared " + diagnostics);
                phase = "start_ack";
                if (!backendPrintJobId.isEmpty()) {
                    acknowledgePrintJob(apiBaseUrl, token, job, "PRINTING", null, null);
                }
                phase = "physical_print";
                if (config.optBoolean(KitchenPrintPrefs.PREF_SIMULATION_MODE, false)) {
                    writeSimulatedPrint(job, bytes);
                } else {
                    NativePrinterWriter.print(
                        getApplicationContext(),
                        mode,
                        config.optString(KitchenPrintPrefs.PREF_IP_ADDRESS, ""),
                        config.optInt(KitchenPrintPrefs.PREF_PORT, 9100),
                        bytes,
                        diagnostics,
                        config.optString(KitchenPrintPrefs.PREF_BLUETOOTH_TRANSPORT_PROFILE, "AUTO"),
                        config.optBoolean(KitchenPrintPrefs.PREF_RETRY_BLUETOOTH_AFTER_PARTIAL_FAILURE, false)
                    );
                }
                physicalPrintCompleted = true;
                phase = "persist_completion";
                KitchenPrintJobStore.markSuccess(prefs, jobId);
            } catch (Exception error) {
                boolean retryable = !physicalPrintCompleted && !(error instanceof IllegalArgumentException) &&
                    !(error instanceof PrinterWriteException && ((PrinterWriteException) error).deliveryPossible);
                Log.e(LOG_TAG, "Print attempt failed printJobId=" + backendPrintJobId +
                    " localJobId=" + jobId + " printerId=" + job.optString("printerId", "kitchen") +
                    " attempt=" + job.optInt("attempts", 0) + " transport=" + mode +
                    " phase=" + phase + " retryable=" + retryable +
                    " exceptionClass=" + error.getClass().getName() + " message=" + error.getMessage(), error);
                KitchenPrintJobStore.markFailed(prefs, jobId, error.getMessage(), retryable,
                    "physical_print".equals(phase) ? "PRINTER_ERROR" : "PRINT_JOB_ERROR");
                retryPendingAcks(apiBaseUrl, token, prefs);
                saveLastError(error.getMessage());
                // A failed or backoff-delayed job must not block later ready jobs in the
                // local queue (for example, a newly requested test print).
                continue;
            }
            if (!orderId.isEmpty()) seenIds.add(orderId);
            prefs
                .edit()
                .putLong(KitchenPrintPrefs.PREF_LAST_PRINTED_AT, System.currentTimeMillis())
                .remove(KitchenPrintPrefs.PREF_LAST_ERROR)
                .apply();
            Log.d(LOG_TAG, "Print job succeeded id=" + jobId + " order=" + orderId);
            // A failed HTTP ack or cooldown interruption cannot turn a printed receipt into a retry.
            retryPendingAcks(apiBaseUrl, token, prefs);
            Thread.sleep(1000);
        }
    }

    private void retryPendingAcks(String apiBaseUrl, String token, SharedPreferences prefs) throws Exception {
        JSONArray jobs = KitchenPrintJobStore.pendingAcks(prefs);
        for (int index = 0; index < jobs.length(); index++) {
            JSONObject job = jobs.getJSONObject(index);
            try {
                boolean completed = KitchenPrintJobStore.STATUS_SUCCESS.equals(job.optString("status"));
                acknowledgePrintJob(apiBaseUrl, token, job, completed ? "PRINTED" : "FAILED",
                    completed ? null : job.optString("errorCode", "PRINTER_ERROR"),
                    completed ? null : job.optString("lastError"),
                    completed ? null : !job.optBoolean("retryBlocked", false));
                KitchenPrintJobStore.markAcknowledged(prefs, job.getString("id"));
            } catch (Exception error) {
                Log.e(LOG_TAG, "Job ack pending printJobId=" + job.optString("backendPrintJobId") +
                    " attempt=" + job.optInt("attempts") + "; ack replay performs no physical print", error);
            }
        }
    }

    private JSONObject resolveKitchenPayload(JSONObject payload) {
        JSONArray orders = payload.optJSONArray("orders");
        if (orders == null) return payload;
        JSONObject firstOrder = orders.optJSONObject(0);
        return firstOrder == null ? payload : firstOrder;
    }

    private String getPayloadString(JSONObject payload, String key, String fallback) {
        String value = payload.optString(key, fallback);
        return value == null || value.trim().isEmpty() || "null".equals(value) ? fallback : value.trim();
    }

    private JSONArray claimPrintJobs(String apiBaseUrl, String token, SharedPreferences prefs) throws Exception {
        String baseUrl = apiBaseUrl.endsWith("/") ? apiBaseUrl.substring(0, apiBaseUrl.length() - 1) : apiBaseUrl;
        String printerId = prefs.getString(KitchenPrintPrefs.PREF_PRINTER_ID, "kitchen");
        String androidDeviceId = getAndroidDeviceId();
        int limit = Math.max(1, Math.min(50, 20));
        URL url = new URL(baseUrl + "/api/v1/print-jobs/claim");
        JSONObject requestBody = new JSONObject();
        requestBody.put("printerId", printerId);
        requestBody.put("androidDeviceId", androidDeviceId);
        requestBody.put("limit", limit);
        requestBody.put("refundReceipts", true);
        requestBody.put("splitReceipts", true);
        byte[] bytes = requestBody.toString().getBytes(StandardCharsets.UTF_8);
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setRequestMethod("POST");
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(8000);
        connection.setDoOutput(true);
        connection.setRequestProperty("Authorization", "Bearer " + token);
        connection.setRequestProperty("Content-Type", "application/json");
        connection.setRequestProperty("Content-Length", String.valueOf(bytes.length));
        try (OutputStream output = connection.getOutputStream()) {
            output.write(bytes);
        }

        int status = connection.getResponseCode();
        BufferedReader reader = new BufferedReader(
            new InputStreamReader(status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream())
        );
        StringBuilder body = new StringBuilder();
        String line;
        while ((line = reader.readLine()) != null) body.append(line);
        reader.close();
        connection.disconnect();

        if (status < 200 || status >= 300) {
            throw new Exception("Print job claim failed with HTTP " + status);
        }

        JSONObject response = new JSONObject(body.toString());
        JSONArray data = response.optJSONArray("data");
        return data == null ? new JSONArray() : data;
    }

    private void acknowledgePrintJob(
        String apiBaseUrl,
        String token,
        JSONObject job,
        String status,
        String errorCode,
        String errorMessage
    ) throws Exception {
        acknowledgePrintJob(apiBaseUrl, token, job, status, errorCode, errorMessage, null);
    }

    private void acknowledgePrintJob(
        String apiBaseUrl, String token, JSONObject job, String status,
        String errorCode, String errorMessage, Boolean retryable
    ) throws Exception {
        String backendPrintJobId = job.optString("backendPrintJobId", "");
        if (backendPrintJobId.isEmpty()) return;

        String baseUrl = apiBaseUrl.endsWith("/") ? apiBaseUrl.substring(0, apiBaseUrl.length() - 1) : apiBaseUrl;
        URL url = new URL(baseUrl + "/api/v1/print-jobs/" + backendPrintJobId + "/ack");
        JSONObject body = new JSONObject();
        body.put("printerId", job.optString("printerId", "kitchen"));
        body.put("androidDeviceId", getAndroidDeviceId());
        body.put("status", status);
        java.text.SimpleDateFormat timestampFormat = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US);
        timestampFormat.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
        body.put("timestamp", timestampFormat.format(new java.util.Date()));
        body.put("attemptNumber", Math.max(0, job.optInt("attempts", 0)));
        if (retryable != null) body.put("retryable", retryable);
        if (errorCode != null) body.put("errorCode", errorCode);
        if (errorMessage != null) body.put("errorMessage", errorMessage);

        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setRequestMethod("PATCH");
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(8000);
        connection.setDoOutput(true);
        connection.setRequestProperty("Authorization", "Bearer " + token);
        connection.setRequestProperty("Content-Type", "application/json");
        connection.setRequestProperty("Content-Length", String.valueOf(bytes.length));
        try (OutputStream output = connection.getOutputStream()) {
            output.write(bytes);
        }

        int responseCode = connection.getResponseCode();
        connection.disconnect();
        if (responseCode == 410 && "RECEIPT".equals(job.optString("printType"))) {
            // The admin closed an expired claim or the provider reversed the refund.
            // Drop late acknowledgements but never start a physical print.
            if ("PRINTING".equals(status)) throw new IllegalArgumentException("Receipt closed before printing.");
            return;
        }
        if (responseCode < 200 || responseCode >= 300) {
            throw new Exception("Print job acknowledgement failed with HTTP " + responseCode);
        }
    }

    private String getAndroidDeviceId() {
        String id = Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
        return id == null || id.trim().isEmpty() ? "android-unknown" : id.trim();
    }

    private String encode(String value) throws Exception {
        return java.net.URLEncoder.encode(value == null ? "" : value, "UTF-8");
    }

    private void writeSimulatedPrint(JSONObject job, byte[] bytes) throws Exception {
        File dir = new File(getExternalFilesDir(null), "simulated-prints");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("Unable to create simulated print directory.");
        }
        String backendPrintJobId = job.optString("backendPrintJobId", job.optString("id", "unknown"));
        int attempt = Math.max(1, job.optInt("attempts", 0));
        File output = new File(dir, "print-job-" + backendPrintJobId + "-attempt-" + attempt + ".bin");
        try (FileOutputStream stream = new FileOutputStream(output)) {
            stream.write(bytes);
        }
        Log.d(LOG_TAG, "Simulated print written to " + output.getAbsolutePath());
    }

    private Set<String> loadSeenIds(SharedPreferences prefs) {
        Set<String> ids = new LinkedHashSet<>();
        String raw = prefs.getString(KitchenPrintPrefs.PREF_SEEN_ORDER_IDS, "");
        if (raw == null || raw.isEmpty()) return ids;
        String[] parts = raw.split(",");
        for (String part : parts) {
            String id = part.trim();
            if (!id.isEmpty()) ids.add(id);
        }
        return ids;
    }

    private String serializeSeenIds(Set<String> ids) {
        StringBuilder builder = new StringBuilder();
        int kept = 0;
        int skip = Math.max(0, ids.size() - 200);
        int index = 0;
        for (String id : ids) {
            if (index++ < skip) continue;
            if (kept++ > 0) builder.append(",");
            builder.append(id);
        }
        return builder.toString();
    }

    private Notification buildNotification(String text) {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Kitchen Auto Print",
                NotificationManager.IMPORTANCE_LOW
            );
            manager.createNotificationChannel(channel);
        }

        Notification.Builder builder =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        return builder
            .setContentTitle(getApplicationInfo().loadLabel(getPackageManager()))
            .setContentText(text)
            .setSmallIcon(getApplicationInfo().icon)
            .setOngoing(true)
            .build();
    }

    private void saveLastError(String error) {
        getPrefs().edit().putString(KitchenPrintPrefs.PREF_LAST_ERROR, error == null ? "Unknown error" : error).apply();
    }

    private SharedPreferences getPrefs() {
        return scopedPreferences != null ? scopedPreferences : KitchenPrintPrefs.get(getApplicationContext());
    }

    private void scheduleRestart() {
        Intent restartIntent = RestaurantTarget.scopeIntent(this, new Intent(this, KitchenAutoPrintRestartReceiver.class));
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
            getApplicationContext(),
            2406,
            restartIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        AlarmManager alarmManager = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (alarmManager != null) {
            alarmManager.set(
                AlarmManager.RTC_WAKEUP,
                System.currentTimeMillis() + 1500,
                pendingIntent
            );
        }
    }
}
