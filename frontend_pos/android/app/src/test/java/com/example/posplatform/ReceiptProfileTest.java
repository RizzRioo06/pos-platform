package com.example.posplatform;

import org.json.JSONObject;
import org.json.JSONArray;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import static org.junit.Assert.*;

public class ReceiptProfileTest {
    @Test public void splitDocumentsKeepCashChangeSeparateFromCardShares() throws Exception {
        JSONObject cash = new JSONObject().put("method","CASH").put("amount",3000).put("received",5000)
            .put("currency","THB").put("orderNumber","ORD-1").put("reference","share-ref").put("date","2026-12-28");
        JSONObject card = new JSONObject().put("method","CARD").put("amount",7000).put("received",7000).put("online",true);
        JSONObject bill = new JSONObject().put("paymentMethod","SPLIT").put("receivedAmount",120)
            .put("orders",new JSONArray().put(new JSONObject().put("grandTotal",100).put("items",new JSONArray())))
            .put("splitTenders",new JSONArray().put(cash).put(card));
        for (String width : new String[]{"58mm","80mm"}) {
            String all = new String(EscPosTicketBuilder.buildPaymentReceiptBytes(null,bill,width,"EN"),StandardCharsets.UTF_8);
            for (String label : new String[]{"Split payment","1. Cash","2. Card","STRIPE SANDBOX","120"})
                assertTrue(all,all.contains(label));
            assertTrue(all,all.matches("(?s).*Change\\s+20.*"));
            JSONObject one = new JSONObject().put("shareReceipt",cash).put("isReprint",true);
            String part = new String(EscPosTicketBuilder.buildPaymentReceiptBytes(null,one,width,"MM"),StandardCharsets.UTF_8);
            for (String label : new String[]{"PAYMENT SHARE","COPY","Paid THB","share-ref","Cash","Change"})
                assertTrue(part,part.contains(label));
            assertFalse(part.contains("PAYMENT RECEIPT"));
            cash.put("source","manual");
            String refund = new String(EscPosTicketBuilder.buildPaymentReceiptBytes(null,new JSONObject()
                .put("refundReceipt",cash).put("paymentMethod","CASH"),width,"EN"),StandardCharsets.UTF_8);
            assertTrue(refund.contains("SHARE REFUND"));
        }
    }

    @Test public void discountIsPrintedOncePerLineOnSalesAndDeliverySlips() throws Exception {
        JSONObject item = new JSONObject().put("manualName","Soup").put("quantity",2)
            .put("unitPrice",10).put("discountAmount","2.55").put("lineTotal",17.45);
        JSONObject order = new JSONObject().put("grandTotal",17.45).put("orderType","DELIVERY")
            .put("items",new JSONArray().put(item));
        JSONObject payload = new JSONObject().put("orders",new JSONArray().put(order));
        for (String width : new String[]{"58mm","80mm"}) {
            for (byte[] bytes : new byte[][]{
                EscPosTicketBuilder.buildPaymentReceiptBytes(null,payload,width,"EN"),
                EscPosTicketBuilder.buildDeliverySlipBytes(null,payload,width,"EN")
            }) {
                String output = new String(bytes, StandardCharsets.UTF_8);
                assertTrue(output, output.contains("Discount") && output.contains("-2.55") && output.contains("17.45"));
                assertEquals(output.indexOf("Discount"), output.lastIndexOf("Discount"));
            }
        }
    }

    @Test public void refundCopiesAreSeparateFromSalesOnBothPaperWidths() throws Exception {
        JSONObject refund = new JSONObject().put("orderNumber", "ORD-20261228-004")
            .put("reference", "7147d42f-0f5a-4ec9-96de-5332aa889803").put("amount", 1255).put("currency","THB")
            .put("source", "stripe").put("date", "2026-12-28");
        JSONObject payload = new JSONObject().put("refundReceipt", refund).put("isReprint", true)
            .put("receiptProfile", new JSONObject().put("isDemo", true).put("name","Maple Cafe"))
            .put("paymentMethod", "PROMPTPAY");
        for (String width : new String[]{"58mm","80mm"}) {
            for (String language : new String[]{"EN","MM"}) {
                String output = new String(EscPosTicketBuilder.buildPaymentReceiptBytes(null,payload,width,language),StandardCharsets.UTF_8);
                for (String text : new String[]{"REFUND RECEIPT","*** COPY ***","Refund THB","12.55","PromptPay","ORD-20261228-004","STRIPE SANDBOX","PAYMENTS ARE SIMULATED"})
                    assertTrue(output.contains(text));
                assertFalse(output.contains("PAYMENT RECEIPT"));
                assertFalse(output.contains("Change"));
            }
        }
        refund.put("source","retail");
        String retail = new String(EscPosTicketBuilder.buildPaymentReceiptBytes(null,payload,"58mm","EN"),StandardCharsets.UTF_8);
        assertTrue(retail.contains("RETAIL RETURN"));
        assertFalse(retail.contains("STRIPE SANDBOX"));
        payload.remove("refundReceipt");
        String sale = new String(EscPosTicketBuilder.buildPaymentReceiptBytes(null,payload,"58mm","EN"),StandardCharsets.UTF_8);
        assertTrue(sale.contains("PAYMENT RECEIPT"));
        assertTrue(sale.contains("*** COPY ***"));
    }

    @Test(expected = IllegalArgumentException.class) public void invalidRefundCannotFallBackToSale() throws Exception {
        EscPosTicketBuilder.buildPaymentReceiptBytes(null,new JSONObject().put("refundReceipt", new JSONObject()),"58mm","EN");
    }

    @Test public void stripeCardIsNotReportedAsCash() throws Exception {
        JSONObject payload = new JSONObject().put("paymentMethod", "CARD").put("orders", new JSONArray());
        String output = new String(EscPosTicketBuilder.buildPaymentReceiptBytes(null, payload, "58mm", "EN"), StandardCharsets.UTF_8);
        assertTrue(output.contains("Card"));
        assertFalse(output.contains("Cash"));
    }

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
