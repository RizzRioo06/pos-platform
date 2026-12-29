# Phase 31 · Profitability and costs

As an administrator, select a period in **Reports** and open **Business
insights → Profitability and costs**. Choose a view, search by product,
SKU, supplier or expense title and use **Needs review** to narrow the list.
Each view links to the relevant admin tools. Viewing and exporting the
report changes no prices, stock, expenses or orders.

## Which figures can I use?

| View | What the figures mean | What to check |
| --- | --- | --- |
| Merchandise | Estimated product gross profit for the selected dates, based on recorded sales and merchandise costs | Missing sale costs, returns, exchanges and products sold below cost |
| Recipes today | Price less the ingredient cost of making one portion now | Missing recipes, insufficient batches, inactive ingredients and base prices below ingredient cost |
| Supplier costs | Last receipt in the selected period compared with the preceding receipt | Cost increases and missing prices before the next purchase |
| Expenses | Spending by type and title, compared with the preceding equal period | New expenses and increased spending |

**Net sales less expenses** in the existing report retains its original
meaning. Ingredient purchases already generate inventory expenses. Merchandise
receipts and the timing of sales can differ from recorded expenses. The
new views are separate analyses. Subtracting every view from sales would
risk counting costs twice. These figures do not establish overall net profit.

### Merchandise

The report uses the same movements as the retail cost summary. Active,
tracked, non-kitchen sale lines count on the shop payment day, falling back
to the order creation time for old records without a payment date. Discounts
are already included in the line total. Cancelled orders and lines are
excluded. Each product ID and SKU is kept separate, including products
without SKUs. Names and unit costs come from sale records.

Retail refunds reduce net product sales on the return day. A restocked
return reverses the original cost. A discarded return leaves that cost in
place. An exchange attributes the replacement cost to the original sold
product and reverses the original cost only when put back into stock.
Delivery fees and refunds without a product allocation stay outside these
item calculations.

For example, four units with a discounted total of ฿36 cost ฿5 each.
A ฿9 refund with restocking and a second restocked exchange for a ฿6.25
replacement leave ฿27 in sales and ฿16.25 in cost. Gross profit is ฿10.75
and margin is 39.8%.

Missing cost on a cost-bearing movement hides profit and margin for that
product. Its known cost subtotal is still visible. A recorded zero is a
valid cost. Margin divides gross profit by positive net sales only. A
return-only period can show negative gross profit and no margin. Later
deliveries never fill gaps in historical sale records.

### Recipes today

For recorded sale estimates, see [Kitchen sales](PHASE32_COST_HISTORY.md).
Even for an older date range, **Recipes today** shows a **current** estimate at the report timestamp.
It uses the active kitchen catalog, current base prices and recipes, then
prices one portion of each dish independently from the oldest remaining
ingredient batches first. Equal purchase dates use batch ID order. No stock
is reserved. Dishes sharing ingredients may compete for the same stock.

The estimate is unavailable if there is no recipe or an ingredient is
inactive or lacks enough tracked stock or batch quantity. Margin uses
the unrounded ingredient total before display rounding. Add-ons, modifiers,
discounts, packaging, labor and overhead are excluded.

### Supplier costs and expenses

The supplier comparison matches supplier ID, product ID and SKU. The
preceding receipt may fall before the selected period. Equal timestamps
use receipt ID order. A blank most recent or preceding cost leaves the
change unknown. An earlier cost of zero permits an absolute change only.
Receipts without linked suppliers are excluded. **Delivery history** opens
the associated supplier, including archived suppliers.

Expenses use the same date bounds as the existing report. Each type and
exact title forms a group. A prior-only group shows zero current spending.
Changes have no percentage when prior spending is zero. Expense share is
shown only for positive net sales. Group totals are rounded to two decimal
places, so fractional-cent inputs can create small rounding differences.

## Integration and rollout

Update the API first, then the web and Android clients. No migration, new
dependency, credentials, shop preferences or backfill are required.

- The admin-only `GET /api/v1/reports/insights` response adds
  `profitability.merchandise`, `recipes`, `supplierCosts` and `expenses` in
  the existing consistent report snapshot. It retains the current period
  parameters and private, no-store policy.
- **CSV** includes all entries, independent of search, review filters and
  pagination. Unknown numbers are blank. Recipe snapshot and receipt times
  use UTC. The screen formats timestamps in the shop time zone. Supplier
  contact details and expense notes are excluded. Share this file only
  with people who should see costs. The existing PDFs are unchanged.

## Manual checks

1. In a demo shop, open **Recipes today**, filter **Needs review** and
   confirm that unpriced dishes show a dash. Change the report date and
   check that the recipe estimate still carries a current timestamp.
2. For a demo retail sale with known cost, check **Merchandise** after a
   discounted sale and a partial return. Compare supplier receipts for
   the same SKU, then verify expense changes and the CSV in a spreadsheet.
3. On Android in portrait mode, switch views, search, open delivery history
   and save the CSV. Reports should produce no printer jobs. Print a normal
   demo receipt separately and verify the sale total and absence of private
   cost details.

Automated coverage lives in `backend_pos/tests/api/profitability.test.ts`
and `frontend_pos/tests/reportInsights.test.mjs`.
