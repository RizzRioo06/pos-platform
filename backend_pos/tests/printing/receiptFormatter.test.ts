import assert from "node:assert/strict";
import test from "node:test";
import { formatKitchenReceiptText, sampleReceiptPayloads } from "../../scripts/printing/receiptFormatter";

test("receipt formatter includes totals and add-ons for mixed-language orders", () => {
  const payload = sampleReceiptPayloads.mixed!;
  const item = payload.items![0]!;
  const receipt = formatKitchenReceiptText(payload, {
    language: "MM",
    paperSize: "80mm",
  });

  assert.match(receipt, /AHNYAR HOUSE/);
  assert.ok(receipt.includes(item.nameMy!));
  assert.ok(receipt.includes(item.addOns![0]!.nameMy!));
  assert.match(receipt, /TOTAL/);
  assert.match(receipt, /9,500 Ks/);
});

test("receipt formatter supports English and Thai fallback names", () => {
  const englishPayload = sampleReceiptPayloads.english!;
  const thaiPayload = sampleReceiptPayloads.thai!;
  const english = formatKitchenReceiptText(englishPayload, { language: "EN" });
  const thai = formatKitchenReceiptText(thaiPayload, { language: "TH" });

  assert.match(english, /Tea Leaf Salad/);
  assert.ok(thai.includes(thaiPayload.items![0]!.nameTh!));
});
