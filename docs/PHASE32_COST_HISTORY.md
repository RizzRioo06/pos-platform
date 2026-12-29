# Phase 32 · Historical costs

Open **Reports → Business insights → Profitability and costs** as an administrator.
The new views are also available in the full CSV export. Keep the CSV private.

| View | How to read it |
| --- | --- |
| Kitchen sales | Paid, active kitchen lines by dish and SKU. Sales include discounts and charged extras. Gross profit deducts the recorded base recipe estimate only. |
| Profit comparison | Selected and previous periods for kitchen and merchandise gross profit, unallocated refunds and net sales less recorded expenses. |
| Use and losses | Staff consumption, damage, loss and ingredient waste. Review the known cost and the number of unpriced events before comparing periods. |
| Recipes today | What one portion would cost at current batch prices, even when viewing older dates. |

## How estimates work

New kitchen lines get an estimate when entered, including additions to an open
order. All lines submitted together share the remaining ingredient batches
in purchase order, oldest first. For example, if one portion costs ฿10 from
the first batch and the next costs ฿14 from the next batch, two portions in
one submission cost an estimated ฿24. A later submission uses the balances
then available. Estimating a cost never reserves or deducts inventory.

Recipe and price changes leave earlier estimates intact. The report uses
the shop payment date, falling back to order creation for missing payment
dates. Cancelled orders and lines are excluded. The estimate excludes the
cost of extras, packaging, labor and overhead. It cannot establish net profit.

**Needs review** distinguishes lines without history from new lines that
could not be priced, such as a manual dish or a recipe with insufficient
stock. Both hide the affected profit and margin. Known cost is a subtotal.
Zero cost is valid. Margin requires positive sales. Unknown values appear
as dashes on screen and blank fields in the CSV.

Bill refunds from split tenders and successful online refunds reduce shop
net sales once. Their item allocation is unknown, so they appear separately
from dish margins. Merchandise returns keep their existing cost rules.
Ingredient purchases already appear in expenses. Avoid deducting the same
costs again when reading the comparison.

Staff use counts the original dish adjustment once, even when it also
creates a stock movement. Reversing it removes its estimate. Staff use,
damage and loss use recipes for kitchen items and the latest matching
receipt for other products. Waste uses recorded batch usage costs only
when the quantities reconcile. Stock counts are excluded.

## Rollout

1. Back up the intended shop database and verify the target. Apply
   `20261229000100_cost_snapshots` with the existing migration workflow.
2. Generate the Prisma client and build the API before starting the new
   version. Update the web and Android clients after the API.
3. Verify a new demo sale. Older records stay unchanged. There is no
   historical backfill or new configuration.

`CostSnapshot` links to exactly one order line, staff adjustment or product
movement. The unique link prevents duplicate records and cascades on source
deletion. It stores a recipe or receipt basis, creation time and optional
decimal total. A missing row indicates no history. A null cost indicates
that pricing was attempted but unavailable. The private admin endpoint
`GET /api/v1/reports/insights` adds `profitability.history` with `dishes`,
`summary` and optional previous-period figures in `prior`.

## Manual demo check

1. Sell and pay for a dish with a priced recipe. Change the recipe quantity.
   Confirm **Kitchen sales** keeps the original cost while **Recipes today** changes.
2. Reverse a staff meal. Check **Use and losses** and export the CSV. Compare
   a prior period containing older sales and check the missing-history flags.
3. On an Android phone, switch views in portrait mode and open the CSV.
   Check that viewing reports sends no print jobs. Print a demo receipt
   separately and verify the total and absence of private costs.
