package com.example.posplatform;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** Display fields only; never reads Wi-Fi or deployment credentials. */
final class ReceiptProfile {
    private ReceiptProfile() {}

    static String text(JSONObject object, String key) {
        if (object == null || object.isNull(key)) return "";
        return object.optString(key, "").replaceAll("[\\x00-\\x09\\x0b-\\x1f\\x7f]", "").trim();
    }

    static List<String> header(JSONObject payload) {
        JSONObject profile = payload.optJSONObject("receiptProfile");
        String name = text(profile, "name");
        if (name.isEmpty()) name = text(payload, "shopName");
        List<String> rows = new ArrayList<>();
        rows.add(name.isEmpty() ? "Your shop" : name);
        if (profile != null && profile.optBoolean("isDemo", false)) {
            rows.add("DEMO - TEMPORARY DATA");
            rows.add("PAYMENTS ARE SIMULATED");
        }
        for (String key : new String[] {"receiptHeader", "address", "phone", "email", "websiteUrl", "taxId"}) {
            String value = text(profile, key);
            if (!value.isEmpty()) rows.add("taxId".equals(key) ? "Tax ID: " + value : value);
        }
        return rows;
    }

    static String footer(JSONObject payload, String fallback) {
        String value = text(payload.optJSONObject("receiptProfile"), "receiptFooter");
        return value.isEmpty() ? fallback : value;
    }

    static boolean requiresRaster(JSONObject payload) {
        StringBuilder value = new StringBuilder();
        for (String row : header(payload)) value.append(row).append('\n');
        value.append(footer(payload, ""));
        return !value.toString().matches("[\\x20-\\x7e\\n]*");
    }
}
