# Phase 30 · Demand forecasts and supplier performance

Open **Product stock → Planning** as an administrator. **Targets** still opens
first. It uses the restock targets set in the catalog. **Forecast** and
**Purchasing** use existing shop data. Neither view changes stock, edits
targets, places orders automatically or sends messages to suppliers.

## Forecast

Choose 7, 14 or 30 days of cover. The default is 14 days. Search for a
product, scan a barcode or filter by the active supplier from its latest
receipt. The list shows products with the least time left first. **Order
suggested** can include a fast seller even when it is above the catalog's
low-stock threshold.

The forecast assumes the last 30 complete shop days are representative.
It uses the same gross paid units and exact product and SKU matching as
[stock planning](PHASE29_REPLENISHMENT.md). Cancelled orders, cancelled
lines, unpaid orders and today's partial sales are excluded. Returns and
exchanges already affect stock separately. The model does not predict
seasonal peaks or promotions.

| Measure | Calculation |
| --- | --- |
| Daily sales | Gross units sold divided by 30 |
| Days left | Physical stock divided by daily sales |
| Delivery allowance | Supplier's mean time to full receipt, rounded up to a whole shop day |
| Suggested units | Round daily sales × (chosen days + delivery allowance) up to a whole unit, subtract stock and outstanding incoming units, then stop at zero |

For example, a product sells 60 units in 30 days, has six on hand and
three incoming. It has three days left. If deliveries average four days,
a seven-day plan needs 22 units in total. The suggested order is **13 units**.
The app flags the timing risk because the existing six units may run out
before a typical delivery. Open orders reduce the suggested quantity, but
have no promised arrival dates. Check those dates directly with the supplier.

- A product must have a recorded balance for its current SKU before the
  period and continuous tracking since. Missing history, a tracking reset,
  no paid sales or a paused in-stock product prevents a demand suggestion.
  Use Targets or a manual purchase in these cases.
- Recorded stockouts can depress the observed sales rate. The forecast
  shows a warning. Treat that estimate cautiously.
- If delivery time is unknown, only the chosen coverage period is used.
  No supplier timing alert is inferred. A measured same-day delivery is
  zero days.
- Select one supplier group and choose **Review purchase**. The form
  reloads the plan and recomputes quantities. If the selection no longer
  qualifies, return to Planning and review it again. Verify costs, lead
  time and quantities, especially when changing supplier. Saving uses the
  existing stock and incoming-quantity checks. Receiving the order is
  still a separate step.

## Purchasing

**Purchasing** compares orders placed in the last 30 complete shop days
with the preceding 30. Use the supplier filter to narrow all three totals.
Order count, units and value represent original commitments, including
unfulfilled quantities. These figures do not measure expenses or payments.

Supplier cards show current fulfillment for the orders placed in both
periods. A receipt today against an older qualifying order affects its
fulfillment. A purchase created today enters the comparison tomorrow.

- **Open** units are still expected. **Closed short** units are the
  unreceived remainder of orders that staff closed.
- Each fully received order contributes once to the average, even if it
  has multiple products or multiple deliveries. Time is measured from the
  order date to the final linked receipt date in shop calendar days.
  Missing, mismatched or pre-order receipt histories cannot establish an
  interval. Check the sample size before relying on an average.
- **Delivery history** opens the supplier's existing receipt list, including
  standalone deliveries and older receipts. Standalone receipts have no
  order date and cannot contribute to time-to-delivery estimates. Archived
  suppliers remain visible historically and cannot be preselected for
  new purchases.

## Rollout and checks

Update the API first, then the web and Android clients. No migrations,
new credentials, settings, background jobs or dependencies are required.

- The admin-only `GET /api/v1/product-stock/replenishment` response adds
  `forecast` on each product and `purchasing` with period dates and per-supplier
  totals. All figures share the existing consistent inventory snapshot.
- The purchase review link accepts `coverage=7`, `14` or `30` alongside
  `reorder` product IDs. Omit coverage for the original target approach.
  Invalid periods cannot generate suggested lines. The URL supplies
  neither a cost nor a quantity.
- `/admin/suppliers?deliveries=<supplier-id>` opens delivery history filtered
  to a known supplier. Existing routes, permissions and writes are unchanged.

### Manual checks

1. On a fresh demo shop, select **Forecast**. Expect incomplete-history
   messages. **Purchasing** explains empty periods. Existing target and
   manual ordering controls should remain usable.
2. In an isolated demo with adequate history, change the coverage period.
   Confirm days left stays fixed, then select a product and review the
   quantity. Cancel and confirm its catalog target and stock are unchanged.
3. Filter **Purchasing** by supplier, open **Delivery history** and verify
   the selected supplier and any partial receipts. Repeat in portrait on
   Android. Planning should produce no print job. As a hardware check,
   print one ordinary demo receipt and verify its total.

The automated cases in `backend_pos/tests/api/replenishment.test.ts` and
`frontend_pos/tests/replenishment.test.mjs` use fictional histories so the
calculations can be verified without waiting for real sales.
