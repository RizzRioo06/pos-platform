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

public final class EscPosTicketBuilder {
    private static final int RASTER_BAND_ROWS = 120;

    private EscPosTicketBuilder() {}

    public static byte[] buildKitchenTicketBytes(JSONObject order, String shopName, String paperSize) {
        String text = buildKitchenTicketText(order, paperSize);
        return wrapTicket(text);
    }

    public static byte[] buildPaymentReceiptBytes(Context context, JSONObject payload, String paperSize, String language) throws Exception {
        return buildPaymentReceiptBytes(context, payload, paperSize, language, false);
    }

    public static byte[] buildPaymentReceiptBytes(Context context, JSONObject payload, String paperSize, String language, boolean compactMyanmarSpacing) throws Exception {
        if (payload.has("shareReceipt")) {
            String share = shareText(payload, paperSize);
            return ReceiptProfile.requiresRaster(payload) ? wrapRasterTicket(context, share, paperSize) : wrapTicket(share);
        }
        if (payload.has("refundReceipt")) {
            String refund = refundText(payload, paperSize);
            return ReceiptProfile.requiresRaster(payload) ? wrapRasterTicket(context, refund, paperSize) : wrapTicket(refund);
        }
        if ("MM".equals(language)) return buildHybridPaymentReceiptBytes(context, payload, paperSize, compactMyanmarSpacing);
        String text = buildPaymentReceiptText(payload, paperSize, language);
        return ReceiptProfile.requiresRaster(payload) ? wrapRasterTicket(context, text, paperSize) : wrapTicket(text);
    }

    public static byte[] buildDeliverySlipBytes(Context context, JSONObject payload, String paperSize, String language) throws Exception {
        return buildDeliverySlipBytes(context, payload, paperSize, language, false);
    }

    public static byte[] buildDeliverySlipBytes(Context context, JSONObject payload, String paperSize, String language, boolean compactMyanmarSpacing) throws Exception {
        if ("MM".equals(language)) return buildHybridDeliverySlipBytes(context, payload, paperSize, compactMyanmarSpacing);
        String text = buildDeliverySlipText(payload, paperSize, language);
        return ReceiptProfile.requiresRaster(payload) ? wrapRasterTicket(context, text, paperSize) : wrapTicket(text);
    }

    private static byte[] wrapTicket(String text) {
        byte[] body = text.getBytes(StandardCharsets.UTF_8);
        byte[] prefix = new byte[] {0x1b, 0x40, 0x1b, 0x61, 0x00};
        byte[] suffix = new byte[] {0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00};
        byte[] payload = new byte[prefix.length + body.length + suffix.length];
        System.arraycopy(prefix, 0, payload, 0, prefix.length);
        System.arraycopy(body, 0, payload, prefix.length, body.length);
        System.arraycopy(suffix, 0, payload, prefix.length + body.length, suffix.length);
        return payload;
    }

    private static byte[] wrapRasterTicket(Context context, String text, String paperSize) throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        write(output, new byte[] {0x1b, 0x40, 0x1b, 0x61, 0x00});
        write(output, renderTextRaster(context, text, paperSize));
        write(output, new byte[] {0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00});
        return output.toByteArray();
    }

    private static byte[] buildHybridPaymentReceiptBytes(Context context, JSONObject payload, String paperSize, boolean compactMyanmarSpacing) throws Exception {
        JSONArray orders = getPayloadOrders(payload);
        String paymentMethod = optString(payload, "paymentMethod", "CASH");
        double total = sumOrderTotals(orders);
        double received = payload.has("receivedAmount") ? payload.optDouble("receivedAmount", total) : total;
        double change = ("CASH".equals(paymentMethod) || "SPLIT".equals(paymentMethod)) ? Math.max(0, received - total) : 0;
        JSONObject firstOrder = orders.optJSONObject(0);
        String tableLabel = firstOrder == null ? "Walk-in" : getTableLabel(firstOrder);
        String orderLabel = orders.length() == 1 ? getOrderLabel(firstOrder) : tableLabel + " session";
        String solidDivider = divider(paperSize, "=");
        String dashedDivider = divider(paperSize, "-");

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        write(output, new byte[] {0x1b, 0x40, 0x1b, 0x74, 0x1e, 0x1b, 0x61, 0x00});
        appendProfileRaster(output, context, payload, paperSize, compactMyanmarSpacing);
        writeAscii(
            output,
            receiptHeading(payload, paperSize) + "\n" +
            solidDivider + "\n"
        );
        appendHybridReceiptInfoRows(output, context, orders, paymentMethod, paperSize, true, compactMyanmarSpacing);
        writeAscii(output, dashedDivider + "\n" + formatRow("Order", orderLabel, paperSize) + "\n\n");

        appendHybridReceiptItems(output, context, orders, paperSize, dashedDivider, compactMyanmarSpacing);

        writeAscii(
            output,
            solidDivider + "\n" +
            (isDeliveryReceipt(orders) ? formatRow("Delivery fee", formatAmount(sumDeliveryFees(orders)), paperSize) + "\n" : "") +
            splitRows(payload, paperSize) +
            formatRow("Total", formatAmount(total), paperSize) + "\n" +
            formatRow("Received", formatAmount(received), paperSize) + "\n" +
            formatRow("Change", formatAmount(change), paperSize) + "\n" +
            solidDivider + "\n" +
            "\n"
        );
        appendProfileFooterRaster(output, context, payload, paperSize, "Thank you", compactMyanmarSpacing);
        write(output, new byte[] {0x1d, 0x56, 0x42, 0x00});
        return output.toByteArray();
    }

    private static byte[] buildHybridDeliverySlipBytes(Context context, JSONObject payload, String paperSize, boolean compactMyanmarSpacing) throws Exception {
        JSONArray orders = getPayloadOrders(payload);
        JSONObject order = orders.optJSONObject(0);
        String solidDivider = divider(paperSize, "=");
        String dashedDivider = divider(paperSize, "-");
        String orderLabel = orders.length() == 1 ? getOrderLabel(order) : "Delivery session";

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        write(output, new byte[] {0x1b, 0x40, 0x1b, 0x74, 0x1e, 0x1b, 0x61, 0x00});
        appendProfileRaster(output, context, payload, paperSize, compactMyanmarSpacing);
        writeAscii(
            output,
            center("UNPAID DELIVERY SLIP", paperSize) + "\n" +
            solidDivider + "\n"
        );

        JSONObject deliveryDetails = getDeliveryReceiptDetails(order);
        write(output, renderReceiptRasterParagraph(context, "Name: " + getOrderCustomerName(order), paperSize, true, compactMyanmarSpacing));
        write(
            output,
            renderReceiptRasterParagraph(
                context,
                "Delivery Address: " + optString(deliveryDetails, "address", "-"),
                paperSize,
                false,
                compactMyanmarSpacing
            )
        );
        String locationNote = optString(deliveryDetails, "locationNote", "");
        if (!locationNote.isEmpty()) {
            write(output, renderReceiptRasterParagraph(context, "Location / Note: " + locationNote, paperSize, false, compactMyanmarSpacing));
        }
        write(output, renderReceiptRasterParagraph(context, "Time: " + formatTime(""), paperSize, false, compactMyanmarSpacing));
        write(
            output,
            renderReceiptRasterParagraph(
                context,
                "Delivery fee: " + formatAmount(sumDeliveryFees(orders)),
                paperSize,
                true,
                compactMyanmarSpacing
            )
        );
        writeAscii(output, dashedDivider + "\n" + formatRow("Order", orderLabel, paperSize) + "\n\n");

        appendHybridReceiptItems(output, context, orders, paperSize, dashedDivider, compactMyanmarSpacing);

        writeAscii(
            output,
            solidDivider + "\n" +
            formatRow("Delivery fee", formatAmount(sumDeliveryFees(orders)), paperSize) + "\n" +
            formatRow("Total", formatAmount(sumOrderTotals(orders)), paperSize) + "\n" +
            solidDivider + "\n" +
            "\n"
        );
        appendProfileFooterRaster(output, context, payload, paperSize, "Please deliver this order", compactMyanmarSpacing);
        write(output, new byte[] {0x1d, 0x56, 0x42, 0x00});
        return output.toByteArray();
    }

    private static String paymentLabel(String method) {
        if ("SPLIT".equals(method)) return "Split payment";
        if ("CARD".equals(method)) return "Card";
        if ("PROMPTPAY".equals(method)) return "PromptPay";
        return "Cash";
    }

    private static void appendHybridReceiptInfoRows(
        ByteArrayOutputStream output,
        Context context,
        JSONArray orders,
        String paymentMethod,
        String paperSize,
        boolean includeMethod,
        boolean compactMyanmarSpacing
    ) throws Exception {
        JSONObject order = orders.optJSONObject(0);
        if (isDeliveryReceipt(orders)) {
            JSONObject deliveryDetails = getDeliveryReceiptDetails(order);
            write(output, renderReceiptRasterParagraph(context, "Name: " + getOrderCustomerName(order), paperSize, true, compactMyanmarSpacing));
            write(
                output,
                renderReceiptRasterParagraph(
                    context,
                    "Delivery Address: " + optString(deliveryDetails, "address", "-"),
                    paperSize,
                    false,
                    compactMyanmarSpacing
                )
            );
            String locationNote = optString(deliveryDetails, "locationNote", "");
            if (!locationNote.isEmpty()) {
                write(output, renderReceiptRasterParagraph(context, "Location / Note: " + locationNote, paperSize, false, compactMyanmarSpacing));
            }
            write(output, renderReceiptRasterParagraph(context, "Time: " + formatTime(""), paperSize, false, compactMyanmarSpacing));
            if (includeMethod) {
                writeAscii(output, formatRow("Method", paymentLabel(paymentMethod), paperSize) + "\n");
            }
            return;
        }

        if (isTakeawayReceipt(orders)) {
            write(output, renderReceiptRasterParagraph(context, "Name: " + getOrderCustomerName(order), paperSize, true, compactMyanmarSpacing));
        }
        writeAscii(
            output,
            formatRow("Table", order == null ? "Walk-in" : getTableLabel(order), paperSize) + "\n" +
            formatRow("Date", formatDate(""), paperSize) + "\n" +
            formatRow("Time", formatTime(""), paperSize) + "\n" +
            (includeMethod ? formatRow("Method", paymentLabel(paymentMethod), paperSize) + "\n" : "")
        );
    }

    private static void appendHybridReceiptItems(
        ByteArrayOutputStream output,
        Context context,
        JSONArray orders,
        String paperSize,
        String dashedDivider,
        boolean compactMyanmarSpacing
    ) throws Exception {
        for (int orderIndex = 0; orderIndex < orders.length(); orderIndex++) {
            JSONObject order = orders.optJSONObject(orderIndex);
            if (order == null || isCancelledOrder(order)) continue;
            JSONArray items = order.optJSONArray("items");
            if (items == null) continue;
            for (int itemIndex = 0; itemIndex < items.length(); itemIndex++) {
                JSONObject item = items.optJSONObject(itemIndex);
                if (item == null || "CANCELLED".equals(optString(item, "status", ""))) continue;
                int quantity = item.optInt("quantity", 1);
                double baseTotal = getReceiptItemBaseAmount(item, optString(order, "orderType", "")) * quantity;
                write(
                    output,
                    renderReceiptRasterRow(
                        context,
                        quantity + "x " + getItemName(item, "MM"),
                        formatAmount(baseTotal),
                        paperSize,
                        true,
                        compactMyanmarSpacing
                    )
                );

                String freeOptions = getReceiptFreeOptions(item, "MM");
                if (!freeOptions.isEmpty()) {
                    write(output, renderReceiptRasterRow(context, "  " + freeOptions, formatAmount(0), paperSize, false, compactMyanmarSpacing));
                }

                appendHybridReceiptPaidExtras(output, context, item, quantity, paperSize, compactMyanmarSpacing);
                double discount = item.optDouble("discountAmount", 0);
                if (discount > 0) writeAscii(output, formatRow("  Discount", "-" + formatAmount(discount), paperSize) + "\n");

                String note = optString(item, "customerNote", "").trim();
                if (!note.isEmpty()) {
                    write(output, renderReceiptRasterParagraph(context, "Note: " + note, paperSize, false, compactMyanmarSpacing));
                }
                writeAscii(output, dashedDivider + "\n");
            }
        }
    }

    private static void appendHybridReceiptPaidExtras(
        ByteArrayOutputStream output,
        Context context,
        JSONObject item,
        int quantity,
        String paperSize,
        boolean compactMyanmarSpacing
    ) throws Exception {
        JSONArray modifiers = item.optJSONArray("modifiers");
        if (modifiers != null) {
            for (int index = 0; index < modifiers.length(); index++) {
                JSONObject entry = modifiers.optJSONObject(index);
                if (entry == null) continue;
                double price = getModifierPrice(entry);
                if (price <= 0) continue;
                String name = getName(entry.optJSONObject("modifierOption"), "MM");
                if (!name.isEmpty()) {
                    write(output, renderReceiptRasterRow(context, "  " + name, formatAmount(price * quantity), paperSize, false, compactMyanmarSpacing));
                }
            }
        }

        JSONArray addOns = item.optJSONArray("addOns");
        if (addOns != null) {
            for (int index = 0; index < addOns.length(); index++) {
                JSONObject entry = addOns.optJSONObject(index);
                if (entry == null) continue;
                double price = getAddOnPrice(entry);
                String name = getName(entry.optJSONObject("addOn"), "MM");
                if (!name.isEmpty()) {
                    write(output, renderReceiptRasterRow(context, "  " + name, formatAmount(price * quantity), paperSize, false, compactMyanmarSpacing));
                }
            }
        }
    }

    private static String profileLines(String value, String paperSize) {
        StringBuilder rows = new StringBuilder();
        int width = receiptWidth(paperSize);
        for (String line : value.split("\\n")) {
            int[] points = line.codePoints().toArray();
            for (int offset = 0; offset < points.length; offset += width) {
                int length = Math.min(width, points.length - offset);
                for (int space = 0; space < Math.max(0, (width - length) / 2); space++) rows.append(' ');
                rows.append(new String(points, offset, length)).append("\n");
            }
        }
        return rows.toString();
    }

    private static String profileHeaderText(JSONObject payload, String paperSize) {
        StringBuilder rows = new StringBuilder();
        for (String line : ReceiptProfile.header(payload)) rows.append(profileLines(line, paperSize));
        return rows.toString();
    }

    private static void appendProfileRaster(ByteArrayOutputStream output, Context context, JSONObject payload,
            String paperSize, boolean compact) throws Exception {
        for (String line : ReceiptProfile.header(payload))
            for (String row : line.split("\\n"))
                write(output, renderReceiptRasterParagraph(context, row, paperSize, false, compact));
    }

    private static void appendProfileFooterRaster(ByteArrayOutputStream output, Context context, JSONObject payload,
            String paperSize, String fallback, boolean compact) throws Exception {
        for (String row : ReceiptProfile.footer(payload, fallback).split("\\n"))
            write(output, renderReceiptRasterParagraph(context, row, paperSize, false, compact));
        writeAscii(output, "\n\n");
    }

    private static String receiptHeading(JSONObject payload, String paperSize) {
        String title = "unpaid".equals(payload.optString("receiptDocument")) ? "UNPAID BILL" :
            payload.has("shareReceipt") ? "PAYMENT SHARE" :
            payload.has("refundReceipt") ? "REFUND RECEIPT" : "PAYMENT RECEIPT";
        return center(title, paperSize) + (payload.optBoolean("isReprint", false) ? "\n" + center("*** COPY ***", paperSize) : "");
    }

    private static String splitRows(JSONObject payload, String paperSize) {
        JSONArray parts = payload.optJSONArray("splitTenders");
        if (parts == null) return "";
        StringBuilder rows = new StringBuilder();
        for (int i = 0; i < parts.length(); i++) {
            JSONObject part = parts.optJSONObject(i);
            if (part == null || part.optLong("amount") <= 0) throw new IllegalArgumentException("Invalid payment share");
            String label = (i + 1) + ". " + paymentLabel(part.optString("method"));
            rows.append(formatRow(label, formatAmount(part.optLong("amount") / 100.0), paperSize)).append("\n");
            if (part.optBoolean("online")) rows.append(center("STRIPE SANDBOX", paperSize)).append("\n");
        }
        return rows.toString();
    }

    private static String shareText(JSONObject payload, String paperSize) {
        JSONObject part = payload.optJSONObject("shareReceipt");
        String number = ReceiptProfile.text(part, "orderNumber");
        String reference = ReceiptProfile.text(part, "reference");
        String currency = ReceiptProfile.text(part, "currency");
        String date = ReceiptProfile.text(part, "date");
        long amount = part == null ? 0 : part.optLong("amount", 0);
        long received = part == null ? 0 : part.optLong("received", 0);
        if (amount <= 0 || received < amount || reference.isEmpty() || number.isEmpty() ||
                date.isEmpty() || !currency.matches("[A-Z]{3}")) throw new IllegalArgumentException("Invalid payment share");
        return profileHeaderText(payload, paperSize) + receiptHeading(payload, paperSize) + "\n" +
            (part.optBoolean("online") ? center("STRIPE SANDBOX", paperSize) + "\n" : "") +
            profileLines("Order " + number, paperSize) +
            formatRow("Recorded", date, paperSize) + "\n" +
            formatRow("Method", paymentLabel(part.optString("method")), paperSize) + "\n" +
            formatRow("Paid " + currency, formatAmount(amount / 100.0), paperSize) + "\n" +
            formatRow("Received", formatAmount(received / 100.0), paperSize) + "\n" +
            formatRow("Change", formatAmount((received - amount) / 100.0), paperSize) + "\n" +
            profileLines(reference, paperSize) +
            profileLines(ReceiptProfile.footer(payload, "Thank you"), paperSize);
    }

    private static String refundText(JSONObject payload, String paperSize) {
        JSONObject refund = payload.optJSONObject("refundReceipt");
        String source = ReceiptProfile.text(refund, "source");
        String currency = ReceiptProfile.text(refund, "currency");
        String number = ReceiptProfile.text(refund, "orderNumber");
        String reference = ReceiptProfile.text(refund, "reference");
        String date = ReceiptProfile.text(refund, "date");
        long amount = refund == null ? 0 : refund.optLong("amount", 0);
        if (!currency.matches("[A-Z]{3}") || amount <= 0 || number.isEmpty() || reference.isEmpty() || date.isEmpty() ||
            !("stripe".equals(source) || "retail".equals(source) || "manual".equals(source))) {
            throw new IllegalArgumentException("Invalid refund receipt");
        }
        String total = java.math.BigDecimal.valueOf(amount, 2).toPlainString();
        return profileHeaderText(payload, paperSize) +
            receiptHeading(payload, paperSize) + "\n" + divider(paperSize, "=") + "\n" +
            center("stripe".equals(source) ? "STRIPE SANDBOX" : "manual".equals(source) ? "SHARE REFUND" : "RETAIL RETURN", paperSize) + "\n" +
            profileLines("Order " + number, paperSize) +
            formatRow("Recorded", date, paperSize) + "\n" +
            formatRow("Original method", paymentLabel(payload.optString("paymentMethod")), paperSize) + "\n" +
            formatRow("Refund " + currency, total, paperSize) + "\n" +
            divider(paperSize, "-") + "\n" + center("Refund reference", paperSize) + "\n" +
            profileLines(reference, paperSize) +
            profileLines(ReceiptProfile.footer(payload, "Thank you"), paperSize);
    }

    private static String buildPaymentReceiptText(JSONObject payload, String paperSize, String language) {
        JSONArray orders = getPayloadOrders(payload);
        String paymentMethod = optString(payload, "paymentMethod", "CASH");
        double total = sumOrderTotals(orders);
        double received = payload.has("receivedAmount") ? payload.optDouble("receivedAmount", total) : total;
        double change = ("CASH".equals(paymentMethod) || "SPLIT".equals(paymentMethod)) ? Math.max(0, received - total) : 0;
        JSONObject firstOrder = orders.optJSONObject(0);
        String tableLabel = firstOrder == null ? "Walk-in" : getTableLabel(firstOrder);
        String orderLabel = orders.length() == 1 ? getOrderLabel(firstOrder) : tableLabel + " session";
        String solidDivider = divider(paperSize, "=");
        String dashedDivider = divider(paperSize, "-");
        StringBuilder builder = new StringBuilder();
        builder
            .append(profileHeaderText(payload, paperSize))
            .append(receiptHeading(payload, paperSize)).append("\n")
            .append(solidDivider).append("\n");

        appendReceiptInfoRows(builder, orders, paymentMethod, paperSize, true);
        builder
            .append(dashedDivider).append("\n")
            .append(formatRow("Order", orderLabel, paperSize)).append("\n\n");

        for (int index = 0; index < orders.length(); index++) {
            JSONObject order = orders.optJSONObject(index);
            if (order == null || isCancelledOrder(order)) continue;
            appendReceiptItems(builder, order, language, dashedDivider, paperSize);
        }

        if (isDeliveryReceipt(orders)) {
            builder
                .append(formatRow("Delivery fee", formatAmount(sumDeliveryFees(orders)), paperSize))
                .append("\n");
        }

        builder
            .append(solidDivider).append("\n")
            .append(splitRows(payload, paperSize))
            .append(formatRow("Total", formatAmount(total), paperSize)).append("\n")
            .append(formatRow("Received", formatAmount(received), paperSize)).append("\n")
            .append(formatRow("Change", formatAmount(change), paperSize)).append("\n")
            .append(solidDivider).append("\n")
            .append(profileLines(ReceiptProfile.footer(payload, "Thank you"), paperSize));
        return builder.toString();
    }

    private static String buildDeliverySlipText(JSONObject payload, String paperSize, String language) {
        JSONArray orders = getPayloadOrders(payload);
        JSONObject order = orders.optJSONObject(0);
        String tableLabel = order == null ? "Delivery" : getTableLabel(order);
        String orderLabel = orders.length() == 1 ? getOrderLabel(order) : tableLabel + " session";
        String solidDivider = divider(paperSize, "=");
        String dashedDivider = divider(paperSize, "-");
        StringBuilder builder = new StringBuilder();
        builder
            .append(profileHeaderText(payload, paperSize))
            .append(center("UNPAID DELIVERY SLIP", paperSize)).append("\n")
            .append(solidDivider).append("\n");

        appendReceiptInfoRows(builder, orders, "CASH", paperSize, false);
        builder
            .append(dashedDivider).append("\n")
            .append(formatRow("Order", orderLabel, paperSize)).append("\n\n");

        for (int index = 0; index < orders.length(); index++) {
            JSONObject receiptOrder = orders.optJSONObject(index);
            if (receiptOrder == null || isCancelledOrder(receiptOrder)) continue;
            appendReceiptItems(builder, receiptOrder, language, dashedDivider, paperSize);
        }

        if (isDeliveryReceipt(orders)) {
            builder
                .append(formatRow("Delivery fee", formatAmount(sumDeliveryFees(orders)), paperSize))
                .append("\n");
        }

        builder
            .append(solidDivider).append("\n")
            .append(formatRow("Total", formatAmount(sumOrderTotals(orders)), paperSize)).append("\n")
            .append(solidDivider).append("\n")
            .append(profileLines(ReceiptProfile.footer(payload, "Please deliver this order"), paperSize));
        return builder.toString();
    }

    private static String buildKitchenTicketText(JSONObject order, String paperSize) {
        StringBuilder builder = new StringBuilder();
        if (order.optBoolean("demoMode", false)) builder.append("DEMO - TEMPORARY DATA\n");
        builder
            .append("Order ID: ")
            .append(normalize(getOrderLabel(order)))
            .append("\nTable: ")
            .append(normalize(getTableLabel(order)))
            .append("\nType: ")
            .append(normalize(optString(order, "orderType", optString(order, "type", "-"))))
            .append("\n")
            .append(divider(paperSize))
            .append("\n");

        String orderNote = optString(order, "orderNote", "").trim();
        if (!orderNote.isEmpty()) {
            builder
                .append("Order note: ")
                .append(normalize(orderNote))
                .append("\n")
                .append(divider(paperSize))
                .append("\n");
        }

        JSONArray items = order.optJSONArray("items");
        if (items != null) {
            for (int index = 0; index < items.length(); index++) {
                JSONObject item = items.optJSONObject(index);
                if (item == null) continue;

                builder
                    .append(item.optInt("quantity", 1))
                    .append("x ")
                    .append(normalize(getItemName(item)))
                    .append("\n");

                appendModifiers(builder, item);
                appendAddOns(builder, item);

                String note = optString(item, "customerNote", "").trim();
                if (!note.isEmpty()) {
                    builder.append("  Note: ").append(normalize(note)).append("\n");
                }
            }
        }

        builder.append(divider(paperSize)).append("\n");
        return builder.toString();
    }

    private static JSONArray getPayloadOrders(JSONObject payload) {
        JSONArray orders = payload.optJSONArray("orders");
        if (orders != null) return orders;
        JSONArray fallback = new JSONArray();
        fallback.put(payload);
        return fallback;
    }

    private static void appendReceiptItems(StringBuilder builder, JSONObject order, String language, String dashedDivider, String paperSize) {
        JSONArray items = order.optJSONArray("items");
        if (items == null) return;
        for (int index = 0; index < items.length(); index++) {
            JSONObject item = items.optJSONObject(index);
            if (item == null || "CANCELLED".equals(optString(item, "status", ""))) continue;
            int quantity = item.optInt("quantity", 1);
            double baseTotal = getReceiptItemBaseAmount(item, optString(order, "orderType", "")) * quantity;
            builder
                .append(formatRow(quantity + "x " + normalize(getItemName(item, language), language), formatAmount(baseTotal), paperSize))
                .append("\n");
            String freeOptions = getReceiptFreeOptions(item, language);
            if (!freeOptions.isEmpty()) {
                builder.append(formatRow("  " + normalize(freeOptions, language), formatAmount(0), paperSize)).append("\n");
            }
            appendReceiptPaidExtras(builder, item, quantity, language, paperSize);
            double discount = item.optDouble("discountAmount", 0);
            if (discount > 0) builder.append(formatRow("  Discount", "-" + formatAmount(discount), paperSize)).append("\n");
            builder.append(dashedDivider).append("\n");
        }
    }

    private static void appendReceiptInfoRows(
        StringBuilder builder,
        JSONArray orders,
        String paymentMethod,
        String paperSize,
        boolean includeMethod
    ) {
        JSONObject order = orders.optJSONObject(0);
        if (isDeliveryReceipt(orders)) {
            JSONObject deliveryDetails = getDeliveryReceiptDetails(order);
            builder.append(formatRow("Name", getOrderCustomerName(order), paperSize)).append("\n");
            appendReceiptTextBlock(builder, "Delivery Address", optString(deliveryDetails, "address", ""));
            String locationNote = optString(deliveryDetails, "locationNote", "");
            if (!locationNote.isEmpty()) appendReceiptTextBlock(builder, "Location / Note", locationNote);
            builder.append(formatRow("Time", formatTime(""), paperSize)).append("\n");
            if (includeMethod) {
                builder
                    .append(formatRow("Method", paymentLabel(paymentMethod), paperSize))
                    .append("\n");
            }
            return;
        }

        if (isTakeawayReceipt(orders)) {
            builder.append(formatRow("Name", getOrderCustomerName(order), paperSize)).append("\n");
        }
        builder
            .append(formatRow("Table", order == null ? "Walk-in" : getTableLabel(order), paperSize)).append("\n")
            .append(formatRow("Date", formatDate(""), paperSize)).append("\n")
            .append(formatRow("Time", formatTime(""), paperSize)).append("\n");
        if (includeMethod) {
            builder
                .append(formatRow("Method", paymentLabel(paymentMethod), paperSize))
                .append("\n");
        }
    }

    private static void appendReceiptTextBlock(StringBuilder builder, String label, String value) {
        builder.append(normalize(label)).append("\n");
        String normalized = normalize(value);
        if (normalized.isEmpty()) {
            builder.append("-\n");
            return;
        }
        String[] lines = normalized.split("\\r?\\n|,\\s*");
        for (String line : lines) {
            String trimmed = line.trim();
            if (!trimmed.isEmpty()) builder.append(trimmed).append("\n");
        }
    }

    private static double sumOrderTotals(JSONArray orders) {
        double total = 0;
        for (int index = 0; index < orders.length(); index++) {
            JSONObject order = orders.optJSONObject(index);
            if (order == null || isCancelledOrder(order)) continue;
            total += order.has("grandTotal")
                ? order.optDouble("grandTotal", 0)
                : order.optDouble("totalAmount", 0);
        }
        return total;
    }

    private static double sumDeliveryFees(JSONArray orders) {
        double total = 0;
        for (int index = 0; index < orders.length(); index++) {
            JSONObject order = orders.optJSONObject(index);
            if (order != null && !isCancelledOrder(order)) total += order.optDouble("deliveryFee", 0);
        }
        return total;
    }

    private static double getReceiptItemBaseAmount(JSONObject item, String orderType) {
        double unitPrice = item.has("unitPrice") ? item.optDouble("unitPrice", 0) : optObjectDouble(item.optJSONObject("menuItem"), "price");
        double boxFeeTotal = item.optDouble("boxFeeTotal", 0);
        double boxFee = boxFeeTotal > 0
            ? boxFeeTotal
            : (
                ("TAKEAWAY".equals(orderType) || "DELIVERY".equals(orderType)) &&
                item.optJSONObject("menuItem") != null &&
                item.optJSONObject("menuItem").optBoolean("boxFeeEnabled", false)
                    ? item.optJSONObject("menuItem").optDouble("boxFee", 5)
                    : 0
            );
        return unitPrice + boxFee;
    }

    private static String getReceiptFreeOptions(JSONObject item, String language) {
        List<String> options = new ArrayList<>();
        JSONArray modifiers = item.optJSONArray("modifiers");
        if (modifiers != null) {
            for (int index = 0; index < modifiers.length(); index++) {
                JSONObject entry = modifiers.optJSONObject(index);
                if (entry == null || getModifierPrice(entry) > 0) continue;
                String name = getName(entry.optJSONObject("modifierOption"), language);
                if (!name.isEmpty()) options.add(name);
            }
        }
        String legacy = optString(item, "options", "").trim();
        if (options.isEmpty() && !legacy.isEmpty()) options.add(legacy);
        return join(options, " + ");
    }

    private static void appendReceiptPaidExtras(StringBuilder builder, JSONObject item, int quantity, String language, String paperSize) {
        JSONArray modifiers = item.optJSONArray("modifiers");
        if (modifiers != null) {
            for (int index = 0; index < modifiers.length(); index++) {
                JSONObject entry = modifiers.optJSONObject(index);
                if (entry == null) continue;
                double price = getModifierPrice(entry);
                if (price <= 0) continue;
                String name = getName(entry.optJSONObject("modifierOption"), language);
                if (!name.isEmpty()) {
                    builder.append(formatRow("  " + normalize(name, language), formatAmount(price * quantity), paperSize)).append("\n");
                }
            }
        }

        JSONArray addOns = item.optJSONArray("addOns");
        if (addOns != null) {
            for (int index = 0; index < addOns.length(); index++) {
                JSONObject entry = addOns.optJSONObject(index);
                if (entry == null) continue;
                double price = getAddOnPrice(entry);
                String name = getName(entry.optJSONObject("addOn"), language);
                if (!name.isEmpty()) {
                    builder.append(formatRow("  " + normalize(name, language), formatAmount(price * quantity), paperSize)).append("\n");
                }
            }
        }
    }

    private static double getModifierPrice(JSONObject entry) {
        if (entry.has("extraPrice")) return entry.optDouble("extraPrice", 0);
        return optObjectDouble(entry.optJSONObject("modifierOption"), "extraPrice");
    }

    private static double getAddOnPrice(JSONObject entry) {
        if (entry.has("price")) return entry.optDouble("price", 0);
        return optObjectDouble(entry.optJSONObject("addOn"), "price");
    }

    private static double optObjectDouble(JSONObject object, String key) {
        return object == null ? 0 : object.optDouble(key, 0);
    }

    private static void appendAddOns(StringBuilder builder, JSONObject item) {
        appendAddOns(builder, item, "EN");
    }

    private static void appendAddOns(StringBuilder builder, JSONObject item, String language) {
        JSONArray addOns = item.optJSONArray("addOns");
        if (addOns != null) {
            for (int index = 0; index < addOns.length(); index++) {
                JSONObject entry = addOns.optJSONObject(index);
                JSONObject addOn = entry == null ? null : entry.optJSONObject("addOn");
                String name = getName(addOn, language);
                if (!name.isEmpty()) builder.append("  + ").append(normalize(name, language)).append("\n");
            }
        }
    }

    private static void appendModifiers(StringBuilder builder, JSONObject item) {
        appendModifiers(builder, item, "EN");
    }

    private static void appendModifiers(StringBuilder builder, JSONObject item, String language) {
        String modifier = optString(item, "options", "").trim();
        if (!modifier.isEmpty()) {
            builder.append("  - ").append(normalize(modifier, language)).append("\n");
        }

        JSONArray modifiers = item.optJSONArray("modifiers");
        if (modifiers != null) {
            for (int index = 0; index < modifiers.length(); index++) {
                JSONObject entry = modifiers.optJSONObject(index);
                JSONObject option = entry == null ? null : entry.optJSONObject("modifierOption");
                JSONObject group = option == null ? null : option.optJSONObject("modifierGroup");
                String optionName = getName(option, language);
                String groupName = getName(group, language);
                if (!optionName.isEmpty()) {
                    if (!groupName.isEmpty()) {
                        builder
                            .append("  - ")
                            .append(normalize(groupName, language))
                            .append(": ")
                            .append(normalize(optionName, language))
                            .append("\n");
                    } else {
                        builder.append("  - ").append(normalize(optionName, language)).append("\n");
                    }
                }
            }
        }
    }

    private static String getTableLabel(JSONObject order) {
        if (order == null) return "Walk-in";
        if ("DELIVERY".equals(optString(order, "orderType", ""))) {
            return "Delivery " + optString(order, "deliverySessionCode", getOrderLabel(order));
        }

        JSONObject table = order.optJSONObject("table");
        String tableName = table == null ? "" : optString(table, "name", "");
        if (!tableName.isEmpty()) return tableName;

        String directTableName = optString(order, "tableName", "");
        if (!directTableName.isEmpty()) return directTableName;

        String tableNumber = optString(order, "tableNumber", "");
        if (!tableNumber.isEmpty()) return "Table " + tableNumber;

        String customerName = optString(order, "customerName", "");
        return customerName.isEmpty() ? "Walk-in" : customerName;
    }

    private static String getOrderLabel(JSONObject order) {
        if (order == null) return "";
        String orderNumber = optString(order, "orderNumber", "");
        if (!orderNumber.isEmpty()) return orderNumber;
        String code = optString(order, "code", "");
        if (!code.isEmpty()) return code;
        String id = optString(order, "id", "");
        return id.length() > 8 ? id.substring(0, 8) : id;
    }

    private static String getItemName(JSONObject item) {
        return getItemName(item, "EN");
    }

    private static String getItemName(JSONObject item, String language) {
        JSONObject menuItem = item.optJSONObject("menuItem");
        String menuName = getName(menuItem, language);
        if (!menuName.isEmpty()) return menuName;
        String manualName = optString(item, "manualName", "");
        if (!manualName.isEmpty()) return manualName;
        return getName(item, language);
    }

    private static String getName(JSONObject object) {
        return getName(object, "EN");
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

    private static String divider(String paperSize) {
        return divider(paperSize, "-");
    }

    private static String divider(String paperSize, String character) {
        int count = receiptWidth(paperSize);
        StringBuilder builder = new StringBuilder();
        for (int index = 0; index < count; index++) builder.append(character);
        return builder.toString();
    }

    private static int receiptWidth(String paperSize) {
        return "58mm".equals(paperSize) ? 32 : 42;
    }

    private static String center(String value, String paperSize) {
        String normalized = normalize(value);
        int spaces = Math.max(0, (receiptWidth(paperSize) - normalized.length()) / 2);
        StringBuilder builder = new StringBuilder();
        for (int index = 0; index < spaces; index++) builder.append(" ");
        builder.append(normalized);
        return builder.toString();
    }

    private static String formatRow(String label, String amount, String paperSize) {
        String normalizedLabel = label == null ? "" : label.trim();
        String normalizedAmount = amount == null ? "" : amount.trim();
        int spaces = Math.max(1, receiptWidth(paperSize) - normalizedLabel.length() - normalizedAmount.length());
        StringBuilder builder = new StringBuilder(normalizedLabel);
        for (int index = 0; index < spaces; index++) builder.append(" ");
        builder.append(normalizedAmount);
        return builder.toString();
    }

    private static String normalize(String value) {
        return value == null ? "" : value.replaceAll("[^\\x20-\\x7E\\n]", "").trim();
    }

    private static String normalize(String value, String language) {
        if ("MM".equals(language)) return value == null ? "" : value.trim();
        return normalize(value);
    }

    private static String formatAmount(double value) {
        if (Math.abs(value - Math.rint(value)) < 0.0001) {
            return String.valueOf(Math.round(value));
        }
        return String.format(java.util.Locale.US, "%.2f", value);
    }

    private static String formatDate(String iso) {
        if (iso == null || iso.length() < 10) {
            java.text.SimpleDateFormat formatter = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US);
            return formatter.format(new java.util.Date());
        }
        return iso.substring(0, 10);
    }

    private static String formatTime(String iso) {
        if (iso == null || iso.length() < 16) {
            java.text.SimpleDateFormat formatter = new java.text.SimpleDateFormat("HH:mm", java.util.Locale.US);
            return formatter.format(new java.util.Date());
        }
        return iso.substring(11, 16);
    }

    private static boolean isTakeawayReceipt(JSONArray orders) {
        JSONObject order = orders.optJSONObject(0);
        return order != null && "TAKEAWAY".equals(optString(order, "orderType", ""));
    }

    private static boolean isDeliveryReceipt(JSONArray orders) {
        JSONObject order = orders.optJSONObject(0);
        return order != null && "DELIVERY".equals(optString(order, "orderType", ""));
    }

    private static boolean isCancelledOrder(JSONObject order) {
        return order != null && "CANCELLED".equals(optString(order, "status", ""));
    }

    private static JSONObject getDeliveryReceiptDetails(JSONObject order) {
        JSONObject details = new JSONObject();
        if (order == null) {
            put(details, "address", "-");
            put(details, "locationNote", "");
            return details;
        }
        List<String> addressLines = new ArrayList<>();
        List<String> locationNotes = new ArrayList<>();
        String address = optString(order, "deliveryAddress", "").trim();
        String[] lines = address.split("\\r?\\n");
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) continue;
            String lower = trimmed.toLowerCase(java.util.Locale.US);
            if (lower.startsWith("phone:")) continue;
            if (lower.startsWith("location:")) {
                String location = trimmed.substring(trimmed.indexOf(':') + 1).trim();
                if (!location.isEmpty()) locationNotes.add(location);
                continue;
            }
            addressLines.add(trimmed);
        }
        put(details, "address", addressLines.isEmpty() ? "-" : join(addressLines, ", "));
        put(details, "locationNote", join(locationNotes, ", "));
        return details;
    }

    private static String getOrderCustomerName(JSONObject order) {
        if (order == null) return "-";
        String customerName = optString(order, "customerName", "").trim();
        return customerName.isEmpty() ? "-" : customerName;
    }

    private static String join(List<String> values, String separator) {
        StringBuilder builder = new StringBuilder();
        for (String value : values) {
            if (builder.length() > 0) builder.append(separator);
            builder.append(value);
        }
        return builder.toString();
    }

    private static void put(JSONObject object, String key, String value) {
        try {
            object.put(key, value);
        } catch (Exception ignored) {
            // JSONObject put only fails for invalid keys; local constants are safe.
        }
    }

    private static byte[] renderTextRaster(Context context, String text, String paperSize) throws Exception {
        int width = "58mm".equals(paperSize) ? 384 : 576;
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(Color.BLACK);
        paint.setTextSize("58mm".equals(paperSize) ? 24 : 29);
        paint.setTypeface(getMyanmarTypeface(context, false));

        int margin = "58mm".equals(paperSize) ? 10 : 14;
        int lineHeight = Math.round(paint.getTextSize() * 1.4f);
        List<String> lines = new ArrayList<>();
        String[] sourceLines = text.split("\\n", -1);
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
            canvas.drawText(lines.get(index), margin, margin + index * lineHeight + baselineOffset, paint);
        }

        byte[] raster = encodeRaster(bitmap);
        bitmap.recycle();
        return raster;
    }

    private static byte[] renderReceiptRasterRow(
        Context context,
        String label,
        String amount,
        String paperSize,
        boolean bold,
        boolean compactMyanmarSpacing
    ) throws Exception {
        int width = rasterWidth(paperSize);
        int margin = compactMyanmarSpacing ? rasterCompactMargin(paperSize) : rasterMargin(paperSize);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(Color.BLACK);
        paint.setTextSize("58mm".equals(paperSize) ? 24 : 29);
        paint.setTypeface(getMyanmarTypeface(context, bold));
        paint.setFakeBoldText(bold);

        String normalizedLabel = label == null ? "" : label.trim();
        String normalizedAmount = amount == null ? "" : amount.trim();
        float amountWidth = normalizedAmount.isEmpty() ? 0 : paint.measureText(normalizedAmount);
        int labelWidth = Math.max(margin * 4, Math.round(width - margin * 3 - amountWidth));
        List<String> labelLines = wrapLine(paint, normalizedLabel, labelWidth);
        int lineHeight = Math.round(paint.getTextSize() * (compactMyanmarSpacing ? 1.24f : 1.4f));
        int height = Math.max(lineHeight + margin * 2, labelLines.size() * lineHeight + margin * 2);

        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.drawColor(Color.WHITE);
        Paint.FontMetrics metrics = paint.getFontMetrics();
        float baselineOffset = -metrics.ascent;
        for (int index = 0; index < labelLines.size(); index++) {
            canvas.drawText(labelLines.get(index), margin, margin + index * lineHeight + baselineOffset, paint);
        }
        if (!normalizedAmount.isEmpty()) {
            paint.setTextAlign(Paint.Align.RIGHT);
            canvas.drawText(normalizedAmount, width - margin, margin + baselineOffset, paint);
            paint.setTextAlign(Paint.Align.LEFT);
        }

        byte[] raster = encodeRaster(bitmap);
        bitmap.recycle();
        return raster;
    }

    private static byte[] renderReceiptRasterParagraph(
        Context context,
        String value,
        String paperSize,
        boolean bold,
        boolean compactMyanmarSpacing
    ) throws Exception {
        int width = rasterWidth(paperSize);
        int margin = compactMyanmarSpacing ? rasterCompactMargin(paperSize) : rasterMargin(paperSize);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(Color.BLACK);
        paint.setTextSize("58mm".equals(paperSize) ? 22 : 26);
        paint.setTypeface(getMyanmarTypeface(context, bold));
        paint.setFakeBoldText(bold);

        List<String> lines = wrapLine(paint, value == null ? "" : value.trim(), width - margin * 2);
        int lineHeight = Math.round(paint.getTextSize() * (compactMyanmarSpacing ? 1.2f : 1.35f));
        int height = Math.max(lineHeight + margin * 2, lines.size() * lineHeight + margin * 2);

        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.drawColor(Color.WHITE);
        Paint.FontMetrics metrics = paint.getFontMetrics();
        float baselineOffset = -metrics.ascent;
        for (int index = 0; index < lines.size(); index++) {
            canvas.drawText(lines.get(index), margin, margin + index * lineHeight + baselineOffset, paint);
        }

        byte[] raster = encodeRaster(bitmap);
        bitmap.recycle();
        return raster;
    }

    private static Typeface getMyanmarTypeface(Context context, boolean bold) {
        try {
            Typeface regular = Typeface.createFromAsset(context.getAssets(), "fonts/NotoSansMyanmar-Regular.ttf");
            return Typeface.create(regular, bold ? Typeface.BOLD : Typeface.NORMAL);
        } catch (Exception error) {
            return Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL);
        }
    }

    private static int rasterWidth(String paperSize) {
        return "58mm".equals(paperSize) ? 384 : 576;
    }

    private static int rasterMargin(String paperSize) {
        return "58mm".equals(paperSize) ? 10 : 14;
    }

    private static int rasterCompactMargin(String paperSize) {
        return "58mm".equals(paperSize) ? 5 : 7;
    }

    private static List<String> wrapLine(Paint paint, String value, int maxWidth) {
        List<String> result = new ArrayList<>();
        String remaining = value == null ? "" : value;
        if (remaining.trim().isEmpty()) {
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
            result.add(remaining.substring(0, count).trim());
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

    private static void write(ByteArrayOutputStream output, byte[] bytes) {
        output.write(bytes, 0, bytes.length);
    }

    private static void writeAscii(ByteArrayOutputStream output, String text) {
        String ascii = (text == null ? "" : text).replaceAll("[^\\x20-\\x7E\\n]", "");
        write(output, ascii.getBytes(StandardCharsets.US_ASCII));
    }

    private static String optString(JSONObject object, String key, String fallback) {
        String value = object.optString(key, fallback);
        return "null".equals(value) ? fallback : value;
    }
}
