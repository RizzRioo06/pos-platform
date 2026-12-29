# Phase 29 · Stock planning and replenishment

## Review a shortage

Sign in as an administrator. Open **Product stock → Planning** or follow
**Review stock and deliveries** on the dashboard. Product alerts count
active tracked products and variants with a known balance. The dashboard
uses its usual cache. Planning reads a fresh snapshot when opened or refreshed.
Ingredient alerts, recipe deductions and ingredient costing stay separate.

1. Start with **Low or sold out**. Search by name, category, barcode or SKU.
   Filter by latest supplier to focus on a delivery. Summary values above
   the filters always cover all tracked products.
2. Check **Reorder** for shortages with a positive restock target.
   **Covered by deliveries** shows shortages already covered by open
   purchases. Edit **Restock target** in the catalog for items with no target.
3. Select up to 100 products sharing the same latest active supplier.
   Products with no active supplier on the latest receipt can be reviewed
   together. Selections persist across searches. Use **Clear** to start over.
4. Choose **Review purchase**. The app reloads stock, checks the whole
   selection and fills in current quantities and the latest known prices.
   Check the supplier, confirm costs, adjust quantities and enter a unique
   purchase number. Missing costs require entry. An explicit zero is valid.
5. **Save purchase order** creates an internal record. Contact the supplier
   separately. Use **Purchase orders** to receive deliveries. Receiving adds
   physical stock. Closing a partial order releases the unreceived balance.
   Manual orders remain available, including orders across supplier groups.

## How to read the numbers

- **Low stock** uses the catalog rule of 20% of target rounded up, or five
  units if there is no positive target. Zero on hand counts as sold out.
  Alerts reflect physical stock even when a delivery is coming.
- **Suggested units** fill the gap between target and on-hand plus incoming
  units for low or sold-out products. A target of 20, two on hand and five
  incoming gives 13 suggested units. Only unreceived quantities on open
  orders for the same product and SKU count. Sales already affect stock.
- **Sold** counts gross tracked units on active lines of paid, uncancelled
  orders in the last 30 completed shop days. The payment date takes precedence
  over the creation date. Returns and exchanges affect stock separately.
  **Slow moving** flags at most one sold when the item is currently available,
  there is evidence of positive opening stock before the period and no
  recorded stockout, tracking gap or SKU change since. New or incomplete
  histories can lack a flag. This rule cannot reconstruct every hour an
  item was available for sale. It never changes the restock target.
- **Estimated value** uses the latest receipt for that exact product and SKU,
  including products without a SKU. A blank latest cost supersedes older
  prices. Unknown costs are excluded from the known subtotal and their units
  are shown separately. Zero stock has zero value. Merchandise corresponds
  to the non-kitchen scope in Reports. Kitchen products are separate and
  use receipt costs, independent of recipe costs.

## Integration and rollout

Update the API before the web and Android clients. No migration, credentials,
dependencies, shop settings or background worker are required.

- `GET /api/v1/dashboard/summary` adds `lowProductCount`. The original
  `lowStockCount` continues to count ingredients.
- `GET /api/v1/product-stock/replenishment` returns the inclusive shop dates,
  time zone and tracked products with incoming units, paid sales, slow flags,
  latest receipt date, active supplier, unit cost and stock value. The
  admin-only read uses a consistent database snapshot and disables caching.
- `/admin/purchase-orders?reorder=...` carries only comma-separated product
  IDs. The existing single-product shortcut still works. No cost or quantity
  is taken from the URL.
- `POST /api/v1/purchase-orders` accepts an optional `expected` object on each
  line with `updatedAt`, `stock`, `initialStock` and `onOrder`. Planning sends
  it for every line. The API compares these values under the existing shop
  lock before saving. A mismatch rejects the entire draft with HTTP 409
  and `REPLENISHMENT_CHANGED`. Return to Planning and review again. Older
  clients and manual purchases retain the original validation.

## Manual checks in a demo shop

1. Give a fictional product a target of 20 and two on hand. Confirm the
   product alert and the 18-unit suggestion. Review the same product in
   two tabs. Save five units in one tab and confirm the second stale
   draft is rejected. Refresh and expect 13 suggested.
2. Receive two units. Expect four on hand, three incoming and 13 suggested.
   Close the remainder and expect 16 suggested. Check the delivery in
   **Movements** and the receipt cost in Planning.
3. On Android, repeat selection and review in portrait mode. Check the
   keyboard leaves the fields and Save button reachable. Planning should
   create no print jobs. For a hardware regression check, print one normal
   demo receipt and check the item name and total on the paired printer.
