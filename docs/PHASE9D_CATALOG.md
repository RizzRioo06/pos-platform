# Catalogs, purchasing and product stock

## What a shop owns

One deployment and database per shop. The database stores the catalog, prices, image paths,
stock, order history and shop profile. Shop uploads need persistent storage and a backup
alongside the database. Changing the storefront style leaves the catalog, kitchen switches,
order type and stock alone. No agency credentials, cross-shop access or billing were added.

Apply `20261227000400_catalog_inventory` after Phase 9C, regenerate Prisma Client
and release the API before the web client. Existing items retain kitchen routing and their
counts. Prior sales have no SKU snapshot and remain ineligible for the new return action.
The ordinary account seed now provisions users only by default. Leave `SEED_SAMPLE_CATALOG`
and `SEED_DEMO_OPERATIONAL_DATA` unset for real shops. Legacy optional seed tools are
separate from the demo importer and can modify existing data.

## Demo catalog choices

Use [the isolated demo setup](DEMO_LOCAL.md). For a fresh, verified demo choose one seed command.

| Command | Starting data |
| --- | --- |
| `npm run demo:seed` | Full restaurant scenario with 15 dishes, recipes, ingredient batches, tables, expenses and historical orders |
| `npm run demo:seed -- --catalog=shop` | Juniper Paper Co. with stationery and accessories |
| `npm run demo:seed -- --catalog=cafe` | Orchard Demo Coffee with drinks, bakery goods and one table |
| `npm run demo:seed -- --catalog=retail` | Stride Demo Goods with four footwear variants, a cap and socks |

Shop and retail packs start with takeaway and zero default fees. Pack-only setups start
without sales history. Rerunning the seed preserves existing demo workspaces.

To add a pack to an existing demo, sign in as admin and open **Settings → Branding → Demo catalogs**.
The importer reads [fictional pack data](../backend_pos/prisma/demo/catalogPacks.json), creates
missing categories and skips matching SKUs or barcodes, including retired items. It preserves
stock, edits and shop settings. It adds items alongside the existing catalog. Keep either the
original SKU or barcode for duplicate detection. If both codes change, the importer may treat
an item as new. A conflicting variant rolls back the import. The API checks demo mode, target,
ownership and admin access. The normal deployment has no demo catalog route.

## Selling and counting stock

- Give each sellable variant its own catalog item, price, image, SKU and current count.
  Share one product code and specify a size or color. Example `HARBOR` with `Blue` and `38`.
  The server includes the options in names for existing receipts and devices. SKU and
  barcode matching ignores case and preserves leading zeros.
- Choose **Use product settings** for merchandise or turn off **Send to kitchen** manually.
  Standard new items keep the existing kitchen default. Only prepared items enter
  kitchen tickets and reprints.
- The catalog filter shows low, sold out, tracked or untracked items. Low means at most
  20% of the restock target rounded up, or five when there is no positive target.
  A sale deducts at order creation. Cancelling an unpaid item restores its tracked units.
  A stale count edit is rejected. A price or image edit leaves the live count untouched.
- Ingredients and FIFO batches remain separate from sellable units. A shoe sale has no
  recipe deduction. Transfers between shops are outside this release.
- Open a paid order as admin to record an adjustment on a tracked, non-kitchen SKU.
  Issue any monetary refund separately and record it once. The POS moves no funds.
  The original receipt remains unchanged. The refundable value uses the paid line per
  unit, including line extras and excluding delivery. Exchange accepts a different available
  SKU in the same group at the same price. Price differences, further returns of a replacement,
  and automatic payment reversals are outside this phase.
- Reports subtract refunds on their shop-local recording date for net sales and profit.
  The dashboard, payment breakdown, charts and item rankings show gross sales.
  Only restock returned units that can be sold again.

## Phase 9E · Receiving product stock

In either catalog view, an admin can choose **+ Receive** for a tracked item. Enter the
number of units delivered and a delivery reference unique to that shipment, such as
`INV-123`. Use the same reference on different variants from the same shipment.
References ignore case and outer whitespace. For split shipments use a separate
reference for each arrival. Include a supplier prefix when invoice numbers overlap.

The server adds units to the current count and logs the receipt in one transaction.
Retrying an identical receipt leaves stock unchanged, even if units have since sold.
Changing the quantity, SKU, supplier or unit cost on a retry raises a conflict.
A sold-out item becomes available again. An intentionally hidden item with positive stock
stays hidden. The restock target, ingredient batches and expenses stay unchanged.

### Suppliers and delivery costs

Apply `20261227000500_product_receiving` after the catalog migration and regenerate
Prisma Client. Update the API before the web app. Earlier receipts stay in the original
stock log and retain duplicate protection. The delivery table starts at this upgrade.

Only admins have access to **Stock → Suppliers**. Add a supplier with a unique name
and optional phone and email. To archive one, choose Edit and clear Active for new
deliveries. To restore it, select Show archived only, edit and enable it again.
Archiving retains past deliveries and blocks new ones for that supplier.

When receiving a product, supplier and cost per unit are optional. A blank cost means
unknown. Zero records a free delivery. The delivery table shows the product and supplier
names at receipt time, quantity, reference, unit cost and extended cost. Filtering by
supplier uses the saved ID, so it includes previous names. Only the admin API returns
purchase costs. Direct receipts leave purchase orders, payments and expenses unchanged.

### Purchase orders and retail costs

Under **Stock → Purchase orders**, choose an active supplier, a unique purchase number
and up to 100 distinct tracked products. Enter the ordered quantity and agreed unit cost.
The order is an internal record. Send any supplier communication separately.

Receive each line against its purchase order. Enter the quantity that arrived and a
delivery reference for that shipment. Stock increases only on receipt. A partial delivery
leaves a balance due. **Close remaining balance** cancels all unreceived units and keeps
past deliveries. If an order is already recorded, use its Receive button to update the
balance. A separate catalog receipt cannot settle that order.

**Reports → Retail cost estimate** and its PDF cover paid, tracked merchandise with
kitchen routing off. Each sale line keeps the most recent delivery cost for that exact
item and SKU when the order line was added. A newer delivery cannot reprice that sale.
Sales use the shop-local payment date. Refunds reduce sales on the return date. Restocking
reverses the original unit cost. Exchanges add the replacement cost at exchange time.

A blank cost on the latest delivery or a missing historical cost counts as unknown.
A zero cost means free. If any affected units have an unknown cost, the report shows
known costs and the number of affected units, and withholds estimated gross profit.
This estimate excludes delivery charges and stays separate from ingredient FIFO,
operating expenses and the overall profit calculation.

## Phase 9F · Product stock

Use **Stock → Product stock** as an admin. On hand is the current sellable-unit count.
On order sums undelivered quantities for that SKU on open and partial purchases.
For low or sold-out products with a target, the order shortcut subtracts on-hand and
incoming units from the target. It opens an editable draft only when there is a shortfall.
Review the quantities and supplier before saving. The suggestion uses the data loaded
when the draft opens. It reserves no units.

- **Stocktake** sets the physical quantity. Enter zero for an empty shelf and leave
  unchecked products blank. A matching count still records the check.
- **Damage** and **Loss** subtract the entered units. They cannot take stock below zero.
  These adjustments leave ingredient inventory, purchase balances and expenses alone.
- Scan a barcode or SKU and press Enter to focus the count field. Enter again returns to
  search. Review includes entries across filters and pages. Use one new reference per
  batch of up to 100 products. Keep it for retries. Drafts live on this page only.
- A changed product rejects the whole batch. Use **Refresh** to keep unchanged entries
  and see which products need recounting. Review again before confirming.
- **Movements** includes the before and after counts, reason, staff member when known
  and reference. Search by name, SKU or reference. The catalog editor links to the
  specific product. The earlier manual stock log remains available.

### Upgrade from product receiving

Apply the following additive migrations in order after `20261227000500_product_receiving`.
Regenerate Prisma Client, then update the API and web app in that order.

1. `20261227000600_purchase_orders` adds purchases and private cost snapshots.
2. `20261228000100_product_movements` starts the movement history. Existing balances
   stay intact. No movements are inferred from older transactions.
3. `20261228000200_staff_stock_snapshot` records whether new staff use deducted stock.
   Undoing a previously untracked use leaves subsequently enabled stock alone. Older
   records retain the previous behavior because their tracking state is unknown.

## Phase 12 · Stocked products and variants

In the [local demo catalog](http://localhost:5175/admin/menu), open the add form and
choose **Use product settings** to enable stock tracking and turn off kitchen routing
and box fees for this draft. Each setting remains editable. The shop's ordering
defaults and existing catalog stay unchanged. The storefront style only affects
presentation. Food and retail items can share a catalog.

For a first variant, enter a shared product code, a unique SKU, a size or color, the
current quantity and the restock target. The barcode is optional. Use a different
SKU for each combination. An opening count of zero marks the item unavailable.

For the next size or color, choose **+ Add variant** in the list or grid. This action
appears on tracked retail variants with a SKU and product code. The editor reloads
the source and keeps the product code fixed. It copies the base names in all three
languages, category and price. Enter the new options, SKU, optional barcode, stock
and restock target separately. Add a photo, description or extras if needed.
Review the receipt name before saving. Saving creates an independent item.

The editor checks the loaded catalog for conflicting identifiers and combinations
before uploading an image. The API makes the final decision, including conflicts
with retired identifiers and changes saved by another operator. This workflow uses
the existing API and schema.

### Quick checks in the fictional demo

1. With the retail pack loaded, find Harbor runner in the grid. Choose **+ Add variant**.
   Try Blue size 38 with a fresh SKU. Confirm the duplicate warning keeps the draft.
2. Change to an unused size, enter a unique barcode starting with zero, and save
   with two units. Search by barcode in list view. Confirm the original count is
   unchanged and the new item has its own stock history.
3. Edit only the new price. Confirm the size appears once on the receipt and stock
   stays at two. In a mixed test sale, verify only the prepared item reaches the kitchen.
4. Open a standard new item and check the existing kitchen and fee defaults. Apply
   **Use product settings**, check the three switches, then cancel. Open a fresh
   draft and confirm the standard defaults return.

## Local acceptance checks

1. Add **Stride Demo Goods** twice. Confirm six new items on a clean catalog and zero on
   repeat. Replace the cap photo, change its price and repeat the import. Both edits should stay.
2. On **New order**, choose Takeaway and Walk-in. Focus search, type `00100200` twice with
   Enter, pay in simulated cash and verify blue size 38 drops from seven to five. An unknown
   barcode or the sold-out `00100203` should add nothing.
3. Open the paid sale. Exchange one for `DEMO-RUN-B39` with restock checked. Verify blue
   size 38 rises to six and size 39 drops to one. Simulate a refund of the other unit without
   restocking. Check the report, original receipt and exhausted return limit.
4. Keep a stock edit open in a second tab. Sell a unit, then save an outdated count.
   Expect a conflict and reload. Cancel the unpaid sale and verify one restoration.
   For the Phase 9E manual stock log, save a new count, reopen the item and expand
   **Recent manual stock changes**. Check the staff name, time and before/after counts.
   The latest ten manual edits, restocks and receipts appear here. Sales and rejected edits stay out.
5. On an isolated Android test device with a keyboard-mode scanner, repeat the scan.
   Check a mixed basket on a test kitchen screen or printer and reprint. Only the prepared
   item should appear. The customer receipt must show both items with the correct size
   and color. Use a hardware-enabled test setup for physical output if the demo simulates it.

6. On a tracked item receive three units using a new delivery reference. Repeat with
   the same reference and quantity, then try four units with that reference. Expect one
   increase of three, one receipt in stock history and a conflict on the changed quantity.

7. Under Stock → Suppliers, add a fictional supplier. Receive three units at 10.15 each
   on a new reference. Expect 30.45 in Product deliveries. Rename and archive the supplier.
   Verify the delivery retains its original name and the supplier disappears from new
   receipts. Restore the supplier and check that a waiter cannot access the page.

8. Create a purchase for five pairs at 12.25 each and a second variant. Confirm stock
   stays unchanged. Receive three pairs, then the last two under another reference.
   Confirm two remain due after the first receipt and zero after the second. Close the
   other variant’s balance. Its stock should stay unchanged.
9. Sell two of the received pairs. In Reports and its PDF, check that known retail costs
   increased by 24.50. Return one with restock and expect 12.25 to reverse. Try a sale
   after a blank-cost receipt. Check the unknown unit count and unavailable gross profit.
10. In Product stock, enter counts for two products. Sell one in a second tab. Confirm the
    first tab rejects both counts. Refresh, recount the changed item, review and confirm.
    Search Movements for the reference and verify both balances.
11. Write off one damaged unit and one lost unit using different references. Confirm
    exceeding on-hand stock is blocked. With a target of ten, one on hand and four due,
    check that the order shortcut proposes five. Cancel the draft and verify no new order.
    Check a waiter cannot open Product stock or Purchase orders.

Run `npm run test:backend` only with the dedicated product test database.
`npm run test:frontend`, `npm run build` and `npm run lint` cover the web client.
The standalone demo integration suite resets its workspace. Keep it off any preserved demo.
