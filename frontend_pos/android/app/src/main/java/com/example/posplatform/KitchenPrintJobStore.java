package com.example.posplatform;

import android.content.SharedPreferences;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

public final class KitchenPrintJobStore {
    public static final String STATUS_PENDING = "pending";
    public static final String STATUS_PRINTING = "printing";
    public static final String STATUS_SUCCESS = "success";
    public static final String STATUS_FAILED = "failed";
    private static final int MAX_ATTEMPTS = 3;
    private static final int MAX_JOBS = 100;

    private KitchenPrintJobStore() {}

    public static synchronized JSONObject enqueue(
        SharedPreferences prefs,
        JSONObject order,
        boolean manual
    ) throws Exception {
        String orderId = order.optString("id", "").trim();
        if (orderId.isEmpty()) throw new Exception("Print job order ID is missing.");

        JSONArray jobs = load(prefs);
        if (!manual) {
            JSONObject existing = findLatestForOrder(jobs, orderId);
            if (existing != null) return new JSONObject(existing.toString());
        }

        long now = System.currentTimeMillis();
        JSONObject job = new JSONObject();
        job.put("id", (manual ? "reprint-" : "order-") + orderId + "-" + UUID.randomUUID());
        job.put("printType", "KITCHEN");
        job.put("orderId", orderId);
        job.put("orderNumber", getOrderLabel(order));
        job.put("status", STATUS_PENDING);
        job.put("attempts", 0);
        job.put("manual", manual);
        job.put("lastError", "");
        job.put("createdAt", now);
        job.put("updatedAt", now);
        job.put("nextAttemptAt", now);
        job.put("payload", new JSONObject(order.toString()));
        job.put("order", new JSONObject(order.toString()));
        jobs.put(job);
        save(prefs, prune(jobs));
        return new JSONObject(job.toString());
    }

    public static synchronized JSONObject enqueuePrintJob(
        SharedPreferences prefs,
        JSONObject backendJob
    ) throws Exception {
        String backendPrintJobId = backendJob.optString("id", "").trim();
        if (backendPrintJobId.isEmpty()) throw new Exception("Backend print job ID is missing.");

        JSONArray jobs = load(prefs);
        JSONObject existing = findByBackendPrintJobId(jobs, backendPrintJobId);
        long now = System.currentTimeMillis();
        if (existing != null) {
            // Redelivery must not erase a completed/active/ambiguous job or its retry backoff.
            return new JSONObject(existing.toString());
        }

        JSONObject order = backendJob.optJSONObject("payload");
        if (order == null) throw new Exception("Backend print job payload is missing.");

        String orderId = backendJob.optString("orderId", order.optString("id", "")).trim();
        if (orderId.isEmpty()) throw new Exception("Print job order ID is missing.");

        JSONObject job = new JSONObject();
        job.put("id", "backend-" + backendPrintJobId);
        job.put("backendPrintJobId", backendPrintJobId);
        job.put("printerId", backendJob.optString("printerId", "kitchen"));
        job.put("printType", backendJob.optString("printType", "KITCHEN"));
        job.put("orderId", orderId);
        job.put("orderNumber", getOrderLabel(order));
        job.put("status", STATUS_PENDING);
        job.put("attempts", backendJob.optInt("attemptCount", 0));
        job.put("maxAttempts", backendJob.optInt("maxAttempts", MAX_ATTEMPTS));
        job.put("manual", false);
        job.put("lastError", "");
        job.put("createdAt", now);
        job.put("updatedAt", now);
        job.put("nextAttemptAt", now);
        job.put("payload", new JSONObject(order.toString()));
        job.put("order", new JSONObject(order.toString()));
        jobs.put(job);
        save(prefs, prune(jobs));
        return new JSONObject(job.toString());
    }

    public static synchronized JSONObject claimNext(SharedPreferences prefs) throws Exception {
        JSONArray jobs = load(prefs);
        long now = System.currentTimeMillis();
        for (int index = 0; index < jobs.length(); index++) {
            JSONObject job = jobs.optJSONObject(index);
            if (job == null) continue;
            String status = job.optString("status", "");
            int attempts = job.optInt("attempts", 0);
            long nextAttemptAt = job.optLong("nextAttemptAt", 0);
            if (
                (STATUS_PENDING.equals(status) || STATUS_FAILED.equals(status)) &&
                !job.optBoolean("retryBlocked", false) &&
                !job.optBoolean("failureAckPending", false) &&
                attempts < job.optInt("maxAttempts", MAX_ATTEMPTS) &&
                nextAttemptAt <= now
            ) {
                job.put("attempts", attempts + 1);
                job.put("status", STATUS_PRINTING);
                job.put("updatedAt", now);
                save(prefs, jobs);
                return new JSONObject(job.toString());
            }
        }
        return null;
    }

    public static synchronized void markSuccess(SharedPreferences prefs, String jobId) throws Exception {
        JSONArray jobs = load(prefs);
        JSONObject job = findById(jobs, jobId);
        if (job == null) return;
        long now = System.currentTimeMillis();
        job.put("status", STATUS_SUCCESS);
        job.put("lastError", "");
        job.put("printedAt", now);
        job.put("completionAckPending", !job.optString("backendPrintJobId", "").isEmpty());
        job.put("failureAckPending", false);
        job.put("updatedAt", now);
        save(prefs, prune(jobs));
    }

    public static synchronized void markFailed(
        SharedPreferences prefs,
        String jobId,
        String error
    ) throws Exception {
        markFailed(prefs, jobId, error, true, "PRINTER_ERROR");
    }

    public static synchronized void markFailed(
        SharedPreferences prefs, String jobId, String error, boolean retryable, String errorCode
    ) throws Exception {
        JSONArray jobs = load(prefs);
        JSONObject job = findById(jobs, jobId);
        if (job == null) return;
        job.put("retryBlocked", !retryable);
        job.put("errorCode", errorCode);
        job.put("failureAckPending", !job.optString("backendPrintJobId", "").isEmpty());
        int attempts = Math.max(1, job.optInt("attempts", 0));
        long now = System.currentTimeMillis();
        job.put("status", STATUS_FAILED);
        job.put("attempts", attempts);
        job.put("lastError", error == null ? "Unknown printer error" : error);
        job.put("updatedAt", now);
        job.put("nextAttemptAt", now + Math.min(60000L, attempts * 5000L));
        save(prefs, jobs);
    }

    public static synchronized void recoverInterrupted(SharedPreferences prefs) throws Exception {
        JSONArray jobs = load(prefs);
        boolean changed = false;
        long now = System.currentTimeMillis();
        for (int index = 0; index < jobs.length(); index++) {
            JSONObject job = jobs.optJSONObject(index);
            if (job != null && STATUS_PRINTING.equals(job.optString("status", ""))) {
                job.put("status", STATUS_FAILED);
                job.put("lastError", "Printing was interrupted; delivery is uncertain. Check the printer before reprinting.");
                job.put("retryBlocked", true);
                job.put("errorCode", "PRINTER_ERROR");
                job.put("failureAckPending", !job.optString("backendPrintJobId", "").isEmpty());
                job.put("updatedAt", now);
                job.put("nextAttemptAt", now);
                changed = true;
            }
        }
        if (changed) save(prefs, jobs);
    }

    public static synchronized JSONArray pendingAcks(SharedPreferences prefs) throws Exception {
        JSONArray result = new JSONArray();
        JSONArray jobs = load(prefs);
        for (int index = 0; index < jobs.length(); index++) {
            JSONObject job = jobs.optJSONObject(index);
            if (job != null && (job.optBoolean("completionAckPending", false) ||
                job.optBoolean("failureAckPending", false))) {
                result.put(new JSONObject(job.toString()));
            }
        }
        return result;
    }

    public static synchronized void markAcknowledged(SharedPreferences prefs, String jobId) throws Exception {
        JSONArray jobs = load(prefs);
        JSONObject job = findById(jobs, jobId);
        if (job == null) return;
        job.put("completionAckPending", false);
        job.put("failureAckPending", false);
        save(prefs, prune(jobs));
    }

    public static synchronized JSONArray getRecent(SharedPreferences prefs) throws Exception {
        JSONArray jobs = load(prefs);
        JSONArray result = new JSONArray();
        for (int index = jobs.length() - 1; index >= 0; index--) {
            JSONObject job = jobs.optJSONObject(index);
            if (job == null) continue;
            JSONObject summary = new JSONObject(job.toString());
            summary.remove("order");
            result.put(summary);
            if (result.length() >= 50) break;
        }
        return result;
    }

    public static synchronized JSONObject findLatestForOrder(
        SharedPreferences prefs,
        String orderId
    ) throws Exception {
        JSONObject job = findLatestForOrder(load(prefs), orderId);
        return job == null ? null : new JSONObject(job.toString());
    }

    private static JSONObject findLatestForOrder(JSONArray jobs, String orderId) {
        for (int index = jobs.length() - 1; index >= 0; index--) {
            JSONObject job = jobs.optJSONObject(index);
            if (job != null && orderId.equals(job.optString("orderId", ""))) return job;
        }
        return null;
    }

    private static JSONObject findById(JSONArray jobs, String jobId) {
        for (int index = 0; index < jobs.length(); index++) {
            JSONObject job = jobs.optJSONObject(index);
            if (job != null && jobId.equals(job.optString("id", ""))) return job;
        }
        return null;
    }

    private static JSONObject findByBackendPrintJobId(JSONArray jobs, String backendPrintJobId) {
        for (int index = jobs.length() - 1; index >= 0; index--) {
            JSONObject job = jobs.optJSONObject(index);
            if (job != null && backendPrintJobId.equals(job.optString("backendPrintJobId", ""))) return job;
        }
        return null;
    }

    private static JSONArray load(SharedPreferences prefs) throws Exception {
        String raw = prefs.getString(KitchenPrintPrefs.PREF_PRINT_JOBS, "[]");
        return new JSONArray(raw == null || raw.trim().isEmpty() ? "[]" : raw);
    }

    private static void save(SharedPreferences prefs, JSONArray jobs) throws Exception {
        // Record completion before sending an HTTP acknowledgement or accepting redelivery.
        if (!prefs.edit().putString(KitchenPrintPrefs.PREF_PRINT_JOBS, jobs.toString()).commit()) {
            throw new Exception("Unable to persist kitchen print job state.");
        }
    }

    private static JSONArray prune(JSONArray jobs) {
        if (jobs.length() <= MAX_JOBS) return jobs;
        JSONArray result = new JSONArray();
        int removable = jobs.length() - MAX_JOBS;
        for (int index = 0; index < jobs.length(); index++) {
            JSONObject job = jobs.optJSONObject(index);
            if (job == null) continue;
            boolean completed = STATUS_SUCCESS.equals(job.optString("status")) &&
                !job.optBoolean("completionAckPending", false);
            if (removable > 0 && completed) {
                removable--;
            } else {
                result.put(job);
            }
        }
        return result;
    }

    private static String getOrderLabel(JSONObject order) {
        JSONArray orders = order.optJSONArray("orders");
        if (orders != null && orders.length() > 0) {
            JSONObject firstOrder = orders.optJSONObject(0);
            if (firstOrder != null) return getOrderLabel(firstOrder);
        }
        String orderNumber = order.optString("orderNumber", "");
        if (!orderNumber.isEmpty()) return orderNumber;
        String code = order.optString("code", "");
        if (!code.isEmpty()) return code;
        return order.optString("id", "");
    }
}
