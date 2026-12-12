package com.example.posplatform;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public final class HybridKitchenTicketBuilder {
    private static final int RASTER_BAND_ROWS = 120;

    private HybridKitchenTicketBuilder() {}

    interface LineRenderer {
        byte[] render(List<String> lines, int width, int fontSize, boolean bold) throws Exception;
    }

    public static byte[] build(
        Context context,
        JSONObject order,
        String paperSize,
        String language
    ) throws Exception {
        return build(context, order, paperSize, language, "NORMAL");
    }

    public static byte[] build(
        Context context,
        JSONObject order,
        String paperSize,
        String language,
        String spacing
    ) throws Exception {
        return build(order, paperSize, language,
            (lines, width, size, bold) -> renderLines(context, lines, width, size, bold, spacing));
    }

    static byte[] build(JSONObject order, String paperSize, String language, LineRenderer renderer) throws Exception {
        if (!"MM".equals(language)) {
            return EscPosTicketBuilder.buildKitchenTicketBytes(order, "", paperSize);
        }

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        write(output, new byte[] {0x1b, 0x40, 0x1b, 0x61, 0x00});
        int width = "58mm".equals(paperSize) ? 384 : 576;

        String header =
            (order.optBoolean("demoMode", false) ? "DEMO - TEMPORARY DATA\n" : "") +
            "Order ID: " + getOrderLabel(order) + "\n" +
            "Table: " + getTableLabel(order) + "\n" +
            "Type: " + optString(order, "orderType", optString(order, "type", "-")) + "\n" +
            "--------------------------------\n";
        write(output, header.getBytes(StandardCharsets.US_ASCII));

        String orderNote = optString(order, "orderNote", "").trim();
        if (!orderNote.isEmpty()) {
            List<String> orderNoteLines = new ArrayList<>();
            orderNoteLines.add("Order note: " + orderNote);
            orderNoteLines.add("--------------------------------");
            write(output, renderer.render(orderNoteLines, width, 26, true));
        }

        JSONArray items = order.optJSONArray("items");
        if (items != null) {
            for (int index = 0; index < items.length(); index++) {
                JSONObject item = items.optJSONObject(index);
                if (item == null) continue;

                List<String> itemLines = new ArrayList<>();
                itemLines.add(getItemTitle(item, language));
                itemLines.addAll(getModifierLines(item, language));
                itemLines.addAll(getAddOnLines(item, language));
                String note = optString(item, "customerNote", "").trim();
                if (!note.isEmpty()) itemLines.add("မှတ်ချက်: " + note);
                itemLines.add("--------------------------------");
                write(output, renderer.render(itemLines, width, 26, false));
            }
        }

        write(output, new byte[] {0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00});
        return output.toByteArray();
    }

    private static byte[] renderLines(
        Context context,
        List<String> sourceLines,
        int width,
        int fontSize,
        boolean bold,
        String spacing
    ) throws Exception {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(Color.BLACK);
        paint.setTextSize(fontSize);
        Typeface typeface;
        try {
            typeface = Typeface.createFromAsset(
                context.getAssets(),
                "fonts/NotoSansMyanmar-Regular.ttf"
            );
        } catch (Exception error) {
            typeface = Typeface.create("sans-serif", Typeface.NORMAL);
        }
        paint.setTypeface(Typeface.create(typeface, bold ? Typeface.BOLD : Typeface.NORMAL));

        boolean compact = "COMPACT".equals(spacing);
        int margin = compact ? 4 : 8;
        int lineHeight = Math.round(fontSize * (compact ? 1.28f : 1.5f));
        List<String> lines = new ArrayList<>();
        for (String sourceLine : sourceLines) {
            lines.addAll(wrapLine(paint, sourceLine, width - margin * 2));
        }

        int height = Math.max(lineHeight + margin * 2, lines.size() * lineHeight + margin * 2);
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.drawColor(Color.WHITE);
        Paint.FontMetrics metrics = paint.getFontMetrics();
        float baselineOffset = -metrics.ascent;
        for (int index = 0; index < lines.size(); index++) {
            float y = margin + index * lineHeight + baselineOffset;
            canvas.drawText(lines.get(index), margin, y, paint);
        }

        byte[] raster = encodeRaster(bitmap);
        bitmap.recycle();
        return raster;
    }

    private static List<String> wrapLine(Paint paint, String value, int maxWidth) {
        List<String> result = new ArrayList<>();
        String remaining = value == null ? "" : value.trim();
        if (remaining.isEmpty()) {
            result.add("");
            return result;
        }

        while (!remaining.isEmpty()) {
            int count = paint.breakText(remaining, true, maxWidth, null);
            if (count <= 0) count = 1;
            if (count < remaining.length()) {
                int space = remaining.lastIndexOf(' ', count);
                if (space > 0) count = space;
            }
            String line = remaining.substring(0, count).trim();
            result.add(line);
            remaining = remaining.substring(count).trim();
        }
        return result;
    }

    private static byte[] encodeRaster(Bitmap bitmap) {
        int width = bitmap.getWidth();
        int height = bitmap.getHeight();
        int widthBytes = (width + 7) / 8;
        ByteArrayOutputStream output = new ByteArrayOutputStream();

        for (int startRow = 0; startRow < height; startRow += RASTER_BAND_ROWS) {
            int bandHeight = Math.min(RASTER_BAND_ROWS, height - startRow);
            write(
                output,
                new byte[] {
                    0x1d,
                    0x76,
                    0x30,
                    0x00,
                    (byte) (widthBytes & 0xff),
                    (byte) ((widthBytes >> 8) & 0xff),
                    (byte) (bandHeight & 0xff),
                    (byte) ((bandHeight >> 8) & 0xff),
                }
            );

            for (int y = startRow; y < startRow + bandHeight; y++) {
                for (int byteX = 0; byteX < widthBytes; byteX++) {
                    int packed = 0;
                    for (int bit = 0; bit < 8; bit++) {
                        int x = byteX * 8 + bit;
                        if (x >= width) continue;
                        int pixel = bitmap.getPixel(x, y);
                        int luminance = (
                            Color.red(pixel) * 299 +
                            Color.green(pixel) * 587 +
                            Color.blue(pixel) * 114
                        ) / 1000;
                        if (luminance < 180) packed |= 0x80 >> bit;
                    }
                    output.write(packed);
                }
            }
            output.write(0x0a);
        }
        return output.toByteArray();
    }

    private static List<String> getAddOnLines(JSONObject item, String language) {
        List<String> lines = new ArrayList<>();
        JSONArray addOns = item.optJSONArray("addOns");
        if (addOns != null) {
            for (int index = 0; index < addOns.length(); index++) {
                JSONObject entry = addOns.optJSONObject(index);
                String name = getName(entry == null ? null : entry.optJSONObject("addOn"), language);
                if (!name.isEmpty()) lines.add("+ " + name);
            }
        }
        return lines;
    }

    private static List<String> getModifierLines(JSONObject item, String language) {
        List<String> lines = new ArrayList<>();
        String legacy = optString(item, "options", "").trim();
        if (!legacy.isEmpty()) {
            lines.add("- " + legacy);
        }

        JSONArray modifiers = item.optJSONArray("modifiers");
        if (modifiers != null) {
            for (int index = 0; index < modifiers.length(); index++) {
                JSONObject entry = modifiers.optJSONObject(index);
                JSONObject option = entry == null ? null : entry.optJSONObject("modifierOption");
                JSONObject group = option == null ? null : option.optJSONObject("modifierGroup");
                String optionName = getName(option, language);
                String groupName = getName(group, language);
                if (optionName.isEmpty()) continue;
                lines.add(groupName.isEmpty() ? "- " + optionName : "- " + groupName + ": " + optionName);
            }
        }

        return lines;
    }

    private static String getItemTitle(JSONObject item, String language) {
        return item.optInt("quantity", 1) + "x " + getItemName(item, language);
    }

    private static String getItemName(JSONObject item, String language) {
        JSONObject menuItem = item.optJSONObject("menuItem");
        String name = getName(menuItem, language);
        if (!name.isEmpty()) return name;
        String manualName = optString(item, "manualName", "");
        if (!manualName.isEmpty()) return manualName;
        return getName(item, language);
    }

    private static String getName(JSONObject object, String language) {
        if (object == null) return "";
        if ("MM".equals(language)) {
            String nameMy = optString(object, "nameMy", "");
            if (!nameMy.isEmpty()) return nameMy;
        }
        String nameEn = optString(object, "nameEn", "");
        if (!nameEn.isEmpty()) return nameEn;
        String name = optString(object, "name", "");
        if (!name.isEmpty()) return name;
        String nameMy = optString(object, "nameMy", "");
        if (!nameMy.isEmpty()) return nameMy;
        return optString(object, "nameTh", "");
    }

    private static String getTableLabel(JSONObject order) {
        if ("DELIVERY".equals(optString(order, "orderType", ""))) {
            return "Delivery " + optString(order, "deliverySessionCode", getOrderLabel(order));
        }
        JSONObject table = order.optJSONObject("table");
        String tableName = table == null ? "" : optString(table, "name", "");
        if (!tableName.isEmpty()) return tableName;
        String direct = optString(order, "tableName", "");
        if (!direct.isEmpty()) return direct;
        String number = optString(order, "tableNumber", "");
        return number.isEmpty() ? "Walk-in" : "Table " + number;
    }

    private static String getOrderLabel(JSONObject order) {
        String number = optString(order, "orderNumber", "");
        if (!number.isEmpty()) return number;
        String code = optString(order, "code", "");
        if (!code.isEmpty()) return code;
        String id = optString(order, "id", "");
        return id.length() > 8 ? id.substring(0, 8) : id;
    }

    private static String optString(JSONObject object, String key, String fallback) {
        String value = object.optString(key, fallback);
        return "null".equals(value) ? fallback : value;
    }

    private static void write(ByteArrayOutputStream output, byte[] bytes) {
        output.write(bytes, 0, bytes.length);
    }
}
