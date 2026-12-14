package com.example.posplatform;

import org.json.JSONObject;
import org.json.JSONArray;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import static org.junit.Assert.*;

public class ReceiptProfileTest {
    @Test public void demoReceiptCannotLoseItsSimulationLabel() throws Exception {
        JSONObject payload = new JSONObject().put("orders", new JSONArray())
            .put("receiptProfile", new JSONObject().put("name", "Maple Cafe").put("receiptHeader", "Custom header").put("isDemo", true));
        String output = new String(EscPosTicketBuilder.buildPaymentReceiptBytes(null, payload, "80mm", "EN"), StandardCharsets.UTF_8);
        assertTrue(output.contains("DEMO - TEMPORARY DATA"));
        assertTrue(output.contains("PAYMENTS ARE SIMULATED"));
        assertTrue(output.contains("Custom header"));
    }

    @Test public void demoKitchenTicketRetainsItsLabelWithoutChangingNormalTickets() throws Exception {
        JSONObject order = new JSONObject().put("id", "demo-order").put("items", new JSONArray());
        String normal = new String(EscPosTicketBuilder.buildKitchenTicketBytes(order, "Maple", "58mm"), StandardCharsets.UTF_8);
        assertFalse(normal.contains("DEMO - TEMPORARY DATA"));
        order.put("demoMode", true);
        String demo = new String(EscPosTicketBuilder.buildKitchenTicketBytes(order, "Maple", "58mm"), StandardCharsets.UTF_8);
        assertTrue(demo.contains("DEMO - TEMPORARY DATA"));
    }

    @Test public void nativeReceiptAndDeliveryTemplatesUseTheSnapshot() throws Exception {
        JSONObject payload = new JSONObject().put("shopName", "Old name")
            .put("receiptProfile", new JSONObject().put("name", "Maple Cafe").put("receiptHeader", "Welcome")
                .put("address", "10 Fictional Lane").put("taxId", "DEMO-TAX").put("receiptFooter", "Come again"))
            .put("orders", new JSONArray());
        for (byte[] bytes : new byte[][] {
            EscPosTicketBuilder.buildPaymentReceiptBytes(null, payload, "58mm", "EN"),
            EscPosTicketBuilder.buildDeliverySlipBytes(null, payload, "80mm", "EN")
        }) {
            String output = new String(bytes, StandardCharsets.UTF_8);
            for (String text : new String[] {"Maple Cafe", "Welcome", "10 Fictional Lane", "DEMO-TAX", "Come again"})
                assertTrue(output.contains(text));
            assertFalse(output.contains("Old name"));
        }
    }

    @Test public void usesSavedProfileAndOmitsPrivateFields() throws Exception {
        JSONObject profile = new JSONObject().put("name", "Maple Cafe").put("address", "10 Fictional Lane")
            .put("receiptHeader", "Welcome").put("taxId", "DEMO-TAX").put("receiptFooter", "See you soon")
            .put("wifiPassword", "must-not-print");
        JSONObject payload = new JSONObject().put("shopName", "Untrusted old name").put("receiptProfile", profile);
        String header = String.join("\n", ReceiptProfile.header(payload));
        assertTrue(header.startsWith("Maple Cafe\nWelcome"));
        assertTrue(header.contains("Tax ID: DEMO-TAX"));
        assertFalse(header.contains("must-not-print"));
        assertFalse(header.contains("Untrusted old name"));
        assertEquals("See you soon", ReceiptProfile.footer(payload, "Thank you"));
        assertFalse(ReceiptProfile.requiresRaster(payload));
    }

    @Test public void neutralFallbackAndUnicodeAreSupportedWithoutPrinterCommands() throws Exception {
        assertEquals("Your shop", ReceiptProfile.header(new JSONObject()).get(0));
        JSONObject payload = new JSONObject().put("receiptProfile", new JSONObject().put("name", "Tea \u001b@ ဆိုင်"));
        assertEquals("Tea @ ဆိုင်", ReceiptProfile.header(payload).get(0));
        assertTrue(ReceiptProfile.requiresRaster(payload));
        assertEquals("Thank you", ReceiptProfile.footer(payload, "Thank you"));
    }
}
