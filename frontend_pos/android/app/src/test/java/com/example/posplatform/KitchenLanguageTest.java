package com.example.posplatform;

import static org.junit.Assert.*;
import android.content.SharedPreferences;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class KitchenLanguageTest {
    @Test public void automaticJobsUseNativeLanguageAndReprintsOverrideIt() throws Exception {
        for (String saved : new String[] {"MM", "EN"}) {
            assertEquals(saved, KitchenPrintLanguage.resolve(new JSONObject(), saved));
            for (String explicit : new String[] {"MM", "EN"}) {
                assertEquals(explicit, KitchenPrintLanguage.resolve(
                    new JSONObject().put("isReprint", true).put("kitchenLanguage", explicit), saved));
            }
        }
    }

    @Test public void missingLegacySettingsNormalizeAndMalformedValuesFailClearly() throws Exception {
        assertEquals("EN", KitchenPrintLanguage.resolve(new JSONObject(), null));
        assertEquals("MM", KitchenPrintLanguage.resolve(new JSONObject(), " mm "));
        assertEquals("MM", KitchenPrintLanguage.resolve(new JSONObject().put("kitchenLanguage", JSONObject.NULL), "MM"));
        assertEquals("EN", KitchenPrintLanguage.resolve(new JSONObject().put("kitchenLanguage", " en "), "MM"));
        for (Object invalid : new Object[] {"", "MY", "null", false, 42}) {
            assertThrows(IllegalArgumentException.class, () -> KitchenPrintLanguage.resolve(
                new JSONObject().put("kitchenLanguage", invalid), "MM"));
        }
        assertThrows(IllegalArgumentException.class, () -> KitchenPrintLanguage.resolve(new JSONObject(), "broken"));
    }

    @Test public void staleStartCannotSilentlyReplaceSavedMyanmar() {
        assertEquals("MM", KitchenPrintLanguage.forStart(null, "MM"));
        assertEquals("MM", KitchenPrintLanguage.forStart(" mm ", "MM"));
        assertEquals("EN", KitchenPrintLanguage.forStart("EN", null));
        assertThrows(IllegalArgumentException.class, () -> KitchenPrintLanguage.forStart("EN", "MM"));
        assertThrows(IllegalArgumentException.class, () -> KitchenPrintLanguage.forStart("bad", "MM"));
    }

    private JSONObject settings(String language) throws Exception {
        return new JSONObject().put("kitchenLanguage", language).put("receiptLanguage", "EN")
            .put("connectionMode", "bluetooth").put("paperSize", "80mm");
    }

    @Test public void liveSaveChangesFutureLanguageWithoutTouchingQueueOrAcknowledgements() throws Exception {
        SharedPreferences prefs = new KitchenPrintJobStoreTest().memoryPrefs();
        prefs.edit().putBoolean(KitchenPrintPrefs.PREF_ENABLED, true)
            .putString(KitchenPrintPrefs.PREF_SEEN_ORDER_IDS, "already-printed")
            .putBoolean(KitchenPrintPrefs.PREF_QUEUE_INITIALIZED, true).commit();
        KitchenPrintConfiguration.save(prefs, settings("EN"));
        JSONObject backend = new JSONObject().put("id", "fixture-job").put("orderId", "fixture-order")
            .put("payload", new JSONObject().put("id", "fixture-order"));
        KitchenPrintJobStore.enqueuePrintJob(prefs, backend);
        JSONObject active = KitchenPrintJobStore.claimNext(prefs);
        String queue = prefs.getString(KitchenPrintPrefs.PREF_PRINT_JOBS, "");
        JSONObject snapshot = new JSONObject(prefs.getAll());
        KitchenPrintConfiguration.save(prefs, settings(" mm "));
        assertEquals("EN", snapshot.getString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE));
        assertEquals("MM", KitchenPrintLanguage.resolve(new JSONObject(), prefs.getString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE, null)));
        assertEquals(queue, prefs.getString(KitchenPrintPrefs.PREF_PRINT_JOBS, ""));
        assertEquals("already-printed", prefs.getString(KitchenPrintPrefs.PREF_SEEN_ORDER_IDS, ""));
        assertTrue(prefs.getBoolean(KitchenPrintPrefs.PREF_QUEUE_INITIALIZED, false));
        assertTrue(prefs.getBoolean(KitchenPrintPrefs.PREF_ENABLED, false));
        assertEquals("MM", KitchenPrintLanguage.forStart(null, prefs.getString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE, null)));
        KitchenPrintJobStore.markSuccess(prefs, active.getString("id"));
        KitchenPrintConfiguration.save(prefs, settings("MM"));
        KitchenPrintJobStore.recoverInterrupted(prefs); // A real restart retains completion/ack outbox.
        KitchenPrintJobStore.enqueuePrintJob(prefs, backend);
        assertNull(KitchenPrintJobStore.claimNext(prefs));
        assertEquals(1, KitchenPrintJobStore.pendingAcks(prefs).length());
        assertThrows(IllegalArgumentException.class, () -> KitchenPrintConfiguration.save(prefs, settings("bad")));
        assertEquals("MM", prefs.getString(KitchenPrintPrefs.PREF_KITCHEN_LANGUAGE, ""));
    }

    private JSONObject fixture() throws Exception {
        return new JSONObject().put("id", "isolated-order").put("orderNumber", "TEST")
            .put("orderNote", "အော်ဒါ မှတ်ချက်").put("items", new JSONArray().put(new JSONObject()
                .put("quantity", 3).put("menuItem", new JSONObject().put("nameEn", "Tea").put("nameMy", "လက်ဖက်ရည်"))
                .put("customerNote", "သကြား မထည့်ပါ").put("options", "ပူပူလေး")
                .put("addOns", new JSONArray().put(new JSONObject().put("addOn", new JSONObject()
                    .put("nameEn", "Milk").put("nameMy", "နို့"))))
                .put("modifiers", new JSONArray().put(new JSONObject().put("modifierOption", new JSONObject()
                    .put("nameEn", "Less").put("nameMy", "လျှော့").put("modifierGroup", new JSONObject()
                        .put("nameEn", "Sweetness").put("nameMy", "အချို")))))));
    }

    @Test public void unicodeReachesRasterRendererWithQuantityNotesAddonsAndModifiers() throws Exception {
        for (String paper : new String[] {"58mm", "80mm"}) {
            List<String> lines = new ArrayList<>();
            byte[] marker = new byte[] {0x1d, 0x76, 0x30, 0, 1, 0, 1, 0, (byte) 0x80};
            byte[] ticket = HybridKitchenTicketBuilder.build(fixture(), paper, "MM", (text, width, size, bold) -> {
                assertEquals("58mm".equals(paper) ? 384 : 576, width);
                lines.addAll(text);
                return marker; // No Android canvas/device; assert inputs to the real renderer boundary.
            });
            assertTrue(lines.contains("3x လက်ဖက်ရည်"));
            assertTrue(lines.contains("+ နို့"));
            assertTrue(lines.contains("- အချို: လျှော့"));
            assertTrue(lines.contains("- ပူပူလေး"));
            assertTrue(lines.contains("မှတ်ချက်: သကြား မထည့်ပါ"));
            assertTrue(lines.contains("Order note: အော်ဒါ မှတ်ချက်"));
            assertFalse(new String(ticket, StandardCharsets.US_ASCII).contains("Tea"));
            assertTrue(ticket.length > marker.length);
        }
    }

    @Test public void englishStillUsesExistingEscposBuilder() throws Exception {
        JSONObject order = fixture();
        byte[] ticket = HybridKitchenTicketBuilder.build(order, "80mm", "EN", (lines, width, size, bold) -> {
            fail("English should use the existing text builder"); return null;
        });
        assertArrayEquals(EscPosTicketBuilder.buildKitchenTicketBytes(order, "", "80mm"), ticket);
        assertTrue(new String(ticket, StandardCharsets.US_ASCII).contains("3x Tea"));
    }
}
