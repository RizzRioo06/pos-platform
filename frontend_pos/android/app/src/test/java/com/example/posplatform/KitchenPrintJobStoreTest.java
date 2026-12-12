package com.example.posplatform;

import static org.junit.Assert.*;

import android.content.SharedPreferences;
import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class KitchenPrintJobStoreTest {
    SharedPreferences memoryPrefs() {
        Map<String, Object> values = new HashMap<>();
        SharedPreferences.Editor editor = (SharedPreferences.Editor) Proxy.newProxyInstance(
            getClass().getClassLoader(), new Class<?>[] {SharedPreferences.Editor.class}, (proxy, method, args) -> {
                if (method.getName().startsWith("put")) { values.put((String) args[0], args[1]); return proxy; }
                if (method.getName().equals("commit")) return true;
                if (method.getName().equals("apply")) return null;
                if (method.getName().equals("remove")) { values.remove(args[0]); return proxy; }
                throw new UnsupportedOperationException(method.getName());
            });
        return (SharedPreferences) Proxy.newProxyInstance(getClass().getClassLoader(),
            new Class<?>[] {SharedPreferences.class}, (proxy, method, args) -> {
                if (method.getName().equals("edit")) return editor;
                if (method.getName().equals("getAll")) return new HashMap<>(values);
                if (method.getName().equals("contains")) return values.containsKey(args[0]);
                if (method.getName().startsWith("get")) return values.getOrDefault(args[0], args[1]);
                throw new UnsupportedOperationException(method.getName());
            });
    }

    private JSONObject backendJob(String id) throws Exception {
        return new JSONObject().put("id", id).put("orderId", "order-test")
            .put("printerId", "kitchen").put("maxAttempts", 3).put("attemptCount", 0)
            .put("payload", new JSONObject().put("id", "order-test"));
    }

    private void expireBackoff(SharedPreferences prefs) throws Exception {
        JSONArray jobs = new JSONArray(prefs.getString(KitchenPrintPrefs.PREF_PRINT_JOBS, "[]"));
        for (int i = 0; i < jobs.length(); i++) jobs.getJSONObject(i).put("nextAttemptAt", 0);
        prefs.edit().putString(KitchenPrintPrefs.PREF_PRINT_JOBS, jobs.toString()).commit();
    }

    @Test public void reviewedReprintPayloadRemainsCompatibleAndDeduplicatesByBackendJob() throws Exception {
        SharedPreferences prefs = memoryPrefs();
        JSONObject backend = backendJob("reviewed-reprint").put("printType", "KITCHEN");
        JSONObject payload = backend.getJSONObject("payload")
            .put("orderNumber", "ORD-20261018-098").put("tableId", "table-test")
            .put("tableNumber", "4").put("isReprint", true)
            .put("paperSize", "80mm").put("kitchenLanguage", "MM")
            .put("sourceOrderIds", new JSONArray().put("order-test").put("order-added"))
            .put("kitchenReprintAudit", new JSONObject().put("intentId", "intent-test")
                .put("requesterId", "waiter-test").put("reason", "Damaged kitchen slip"));
        payload.put("items", new JSONArray()
            .put(new JSONObject().put("id", "item-original").put("orderId", "order-test").put("quantity", 1))
            .put(new JSONObject().put("id", "item-added").put("orderId", "order-added").put("quantity", 2)));
        KitchenPrintJobStore.enqueuePrintJob(prefs, backend);
        JSONObject job = KitchenPrintJobStore.claimNext(prefs);
        assertEquals("KITCHEN", job.getString("printType"));
        assertEquals(payload.toString(), job.getJSONObject("payload").toString());
        KitchenPrintJobStore.markSuccess(prefs, job.getString("id"));
        KitchenPrintJobStore.enqueuePrintJob(prefs, backend);
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        // A separately authorized later reprint of the same order remains valid.
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("later-intent"));
        assertEquals("later-intent", KitchenPrintJobStore.claimNext(prefs).getString("backendPrintJobId"));
    }

    @Test public void fourCustomerOrdersAtOneTableRemainIndependent() throws Exception {
        SharedPreferences prefs = memoryPrefs();
        for (int i = 0; i < 4; i++) {
            JSONObject backend = backendJob("customer-job-" + i).put("orderId", "customer-order-" + i);
            backend.getJSONObject("payload").put("id", "customer-order-" + i)
                .put("tableId", "shared-table").put("tableNumber", "4");
            KitchenPrintJobStore.enqueuePrintJob(prefs, backend);
            KitchenPrintJobStore.enqueuePrintJob(prefs, backend);
        }
        java.util.Set<String> orderIds = new java.util.HashSet<>();
        for (int i = 0; i < 4; i++) {
            JSONObject job = KitchenPrintJobStore.claimNext(prefs);
            assertNotNull(job);
            orderIds.add(job.getJSONObject("payload").getString("id"));
            KitchenPrintJobStore.markSuccess(prefs, job.getString("id"));
            KitchenPrintJobStore.markAcknowledged(prefs, job.getString("id"));
        }
        assertEquals(4, orderIds.size());
        assertNull(KitchenPrintJobStore.claimNext(prefs));
    }

    @Test public void firstAttemptSuccessAndLostAckNeverReprints() throws Exception {
        SharedPreferences prefs = memoryPrefs();
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("first"));
        JSONObject job = KitchenPrintJobStore.claimNext(prefs);
        assertEquals(1, job.getInt("attempts"));
        KitchenPrintJobStore.markSuccess(prefs, job.getString("id"));
        // Backend redelivery after a lost PRINTED ack cannot reset success.
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("first"));
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        assertEquals(1, KitchenPrintJobStore.pendingAcks(prefs).length());
        KitchenPrintJobStore.markAcknowledged(prefs, job.getString("id"));
        assertEquals(0, KitchenPrintJobStore.pendingAcks(prefs).length());
        assertNull(KitchenPrintJobStore.claimNext(prefs));
    }

    @Test public void safeFailureBacksOffThenSecondAttemptSucceeds() throws Exception {
        SharedPreferences prefs = memoryPrefs();
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("retry"));
        JSONObject job = KitchenPrintJobStore.claimNext(prefs);
        KitchenPrintJobStore.markFailed(prefs, job.getString("id"), "connect timeout");
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("retry"));
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        KitchenPrintJobStore.markAcknowledged(prefs, job.getString("id"));
        expireBackoff(prefs);
        job = KitchenPrintJobStore.claimNext(prefs);
        assertEquals(2, job.getInt("attempts"));
        KitchenPrintJobStore.markSuccess(prefs, job.getString("id"));
        assertNull(KitchenPrintJobStore.claimNext(prefs));
    }

    @Test public void repeatedSafeFailuresStopAtThreeEvenAfterRedelivery() throws Exception {
        SharedPreferences prefs = memoryPrefs();
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("exhausted"));
        for (int attempt = 1; attempt <= 3; attempt++) {
            expireBackoff(prefs);
            JSONObject job = KitchenPrintJobStore.claimNext(prefs);
            assertEquals(attempt, job.getInt("attempts"));
            KitchenPrintJobStore.markFailed(prefs, job.getString("id"), "connect timeout");
            KitchenPrintJobStore.markAcknowledged(prefs, job.getString("id"));
        }
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("exhausted"));
        expireBackoff(prefs);
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        assertEquals("failed", KitchenPrintJobStore.getRecent(prefs).getJSONObject(0).getString("status"));
    }

    @Test public void partialDeliveryAndInterruptedJobsRequireExplicitNewReprint() throws Exception {
        SharedPreferences prefs = memoryPrefs();
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("partial"));
        JSONObject job = KitchenPrintJobStore.claimNext(prefs);
        KitchenPrintJobStore.markFailed(prefs, job.getString("id"), "BLE status=133", false, "PRINTER_ERROR");
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("partial"));
        expireBackoff(prefs);
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        assertEquals("BLE status=133", KitchenPrintJobStore.pendingAcks(prefs).getJSONObject(0).getString("lastError"));
        KitchenPrintJobStore.markAcknowledged(prefs, job.getString("id"));
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("interrupted"));
        KitchenPrintJobStore.claimNext(prefs);
        KitchenPrintJobStore.recoverInterrupted(prefs);
        expireBackoff(prefs);
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("explicit-reprint"));
        assertNotNull(KitchenPrintJobStore.claimNext(prefs));
    }

    @Test public void failedAckMustCompleteBeforeAnotherPhysicalAttempt() throws Exception {
        SharedPreferences prefs = memoryPrefs();
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("ack-lost"));
        JSONObject job = KitchenPrintJobStore.claimNext(prefs);
        KitchenPrintJobStore.markFailed(prefs, job.getString("id"), "connect timeout");
        expireBackoff(prefs);
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        assertEquals(1, KitchenPrintJobStore.pendingAcks(prefs).length());
        KitchenPrintJobStore.markAcknowledged(prefs, job.getString("id"));
        assertEquals(2, KitchenPrintJobStore.claimNext(prefs).getInt("attempts"));
    }

    @Test public void redeliveryCannotResetActiveJobOrAcknowledgementOutbox() throws Exception {
        SharedPreferences prefs = memoryPrefs();
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("active"));
        JSONObject job = KitchenPrintJobStore.claimNext(prefs);
        KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("active"));
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        KitchenPrintJobStore.markSuccess(prefs, job.getString("id"));
        for (int i = 0; i < 105; i++) KitchenPrintJobStore.enqueuePrintJob(prefs, backendJob("pending-" + i));
        assertEquals("backend-active", KitchenPrintJobStore.pendingAcks(prefs).getJSONObject(0).getString("id"));
    }
}
