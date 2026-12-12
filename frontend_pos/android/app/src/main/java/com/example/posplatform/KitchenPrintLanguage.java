package com.example.posplatform;

import java.util.Locale;
import org.json.JSONObject;

/** One language policy for stored configuration and job overrides. */
public final class KitchenPrintLanguage {
    private KitchenPrintLanguage() {}

    public static String normalize(Object value) {
        if (!(value instanceof String)) return null;
        String language = ((String) value).trim().toUpperCase(Locale.ROOT);
        return "MM".equals(language) || "EN".equals(language) ? language : null;
    }

    public static String saved(String value) {
        if (value == null) return "EN"; // Legacy/new install with no saved selection.
        String language = normalize(value);
        if (language == null) throw new IllegalArgumentException(
            "Invalid native kitchen language. Save EN or MM in Printer Settings before printing.");
        return language;
    }

    public static String resolve(JSONObject payload, String stored) {
        if (!payload.has("kitchenLanguage") || payload.isNull("kitchenLanguage")) return saved(stored);
        String language = normalize(payload.opt("kitchenLanguage"));
        if (language == null) throw new IllegalArgumentException(
            "Invalid job kitchen language. Review the job and request a new confirmed reprint.");
        return language;
    }

    public static String forStart(Object requested, String stored) {
        if (requested == null || requested == JSONObject.NULL) return saved(stored);
        String language = normalize(requested);
        if (language == null) throw new IllegalArgumentException("Kitchen language must be EN or MM.");
        // A stale WebView/default must not overwrite a previously saved language on startup.
        if (stored != null && !language.equals(saved(stored))) throw new IllegalArgumentException(
            "Kitchen language differs from native settings. Save Printer Settings to apply the selected language, then start again.");
        return language;
    }
}
