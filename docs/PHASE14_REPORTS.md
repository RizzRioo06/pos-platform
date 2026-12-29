# Phase 14 · Dashboard and business reports

Open the admin [dashboard](http://localhost:5175/admin/dashboard) or
[reports](http://localhost:5175/admin/reports) in the fictional local demo. Serve the
updated API before the web client. This phase adds no database migration or shop
setting. The existing reports permission applies to the new insights endpoint.

## What the numbers mean

- **Gross sales** count paid, uncancelled orders on the shop payment date. Legacy
  orders without a payment timestamp use their creation date. **Net sales** subtract
  refunds on the day staff recorded them. A refund-only day can be negative.
- **Net sales less expenses** uses recorded expenses. Purchasing stock and recording
  its cost at sale are different measurements. This figure does not also subtract
  the separate retail cost estimate. Keep this distinction when reading older PDFs
  that use the label “Profit”.
- **Retail gross profit** uses tracked non-kitchen sales and the saved unit cost
  at sale. Missing costs prevent a complete estimate. The existing return and
  exchange adjustments still apply.
- **Merchandise on hand** estimates current inventory at the latest receipt cost
  for each active, tracked non-kitchen item and its current SKU. Stock temporarily
  unavailable to customers still counts. A blank latest cost remains unknown.
  Only known values are summed when costs are missing. This is a current snapshot,
  even when the selected sales period is historical. Ingredient batches are separate.
- **Top SKUs** use the ten highest gross unit counts, saved SKU and most recently
  sold name. Only active lines of paid sales contribute. Delivery and later refunds
  are excluded from this ranking.
- **Cashier totals** credit the staff member who confirmed payment. A payment
  covering three orders counts as one payment and three orders. Legacy orders
  without payment IDs each count once. Missing actor records are shown separately
  from identified staff. Cash and PromptPay figures are gross amounts. Use the
  shift record for physical drawer reconciliation.

## Dates and exports

The API chooses Today, Last 7 Days, This Month and This Year according to the
configured shop timezone. Month and year start at the calendar boundary and end
today. Custom dates are inclusive. Select **Apply** after changing a custom date.
The comparison covers the same number of calendar days immediately before the
selected period. It compares an in-progress day to full previous days. Percentage
change is omitted when the previous amount was zero or negative.

The admin-only GET /api/v1/reports/insights endpoint accepts a period of today,
weekly, monthly, yearly or custom. Supply start and end as YYYY-MM-DD for custom
dates. One repeatable-read database transaction supplies the selected summary,
prior summary, valuation, SKU ranking and cashier totals. The browser exports
that snapshot as UTF-8 CSV with the shop timezone, currency and demo marker when
applicable. Blank estimates indicate missing data. Import SKUs as text to retain
leading zeros. The existing English and Myanmar PDF exports, daily usage and
chart filters remain available. Their additional data is fetched separately.

## Manual checks

1. In the fictional local demo, complete a multi-order payment and a separate
   simulated PromptPay sale. Refresh Reports. Check the paid order counts and
   cashier payment counts separately. Compare Dashboard gross, refunds and net.
2. Receive a tracked retail SKU with a cost. Receive the same SKU with a blank
   cost and verify that the current valuation marks those units unpriced.
   Check that historical retail sale costs remain unchanged.
3. Compare adjacent date ranges spanning a month boundary with the device set
   to another timezone. Switch periods rapidly. Verify the selected dates,
   comparison and CSV always describe the final selection.
4. Export a simulated report on desktop and Android. Check the demo label,
   quoted names, totals and the save location. Verify a waiter cannot open Reports.
