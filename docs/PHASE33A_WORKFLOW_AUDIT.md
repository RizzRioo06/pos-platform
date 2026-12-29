# Phase 33A · Shared POS workflow audit

> Historical baseline. For the current behavior, migration and regression
> checks, see [Phases 33B–33H](PHASE33_WORKFLOWS.md).

**Decision** — Keep one React, Express, Prisma and Android codebase. A counter
sale already works in the order service without a table, kitchen or printer.
The cashier screen, catalog filters and background print service still share
restaurant dependencies. A single switch that changes every item's kitchen
flag would change how the shop handles money and stock.

This audit recorded behavior before 33B–33H. The results below describe
the original implementation at the time of the audit.
Separate deployments, databases and uploads remain the isolation boundary.
No new storefront, central portal, subscription, role, provider or migration
is required to use this audit.

## What the tests established

The [workflow tests](../backend_pos/tests/api/workflowBoundaries.test.ts)
exercise the real order, payment, receipt and stock services in the dedicated
test database. They call the local Stripe eligibility calculation only.

| Scenario | Observed result | Implication |
| --- | --- | --- |
| Two counter sales of identical merchandise | Each had its own bill. One settled for ฿50, the other remained payable. Receipt history existed with zero print jobs and zero kitchen tickets for the paid order. | Preserve a printer-free checkout and optional later printing. |
| One ฿50 prepared order and a second ฿100 mixed order at the same table | Staff saw a ฿150 group. Only the prepared line of the mixed order routed to the kitchen. The two lines used separate cost records. The prepared order was individually eligible for online checkout, the mixed order was ineligible. | Share billing across a table. Decide preparation and costing per line. Eligibility is distinct from provider enablement. |
| Rename a fictional watch category from Specials to Watch specials | The same in-stock SKU was absent from the cashier feed under the first name and present under the second. | A display label currently changes what can be sold through the register. |
| Staff service marks an unpaid counter order completed | Payment stayed unpaid. Cashier review returned zero orders until the sale was reopened. | Specify an explicit close and collect policy before changing the lifecycle. This test records a gap. Update it when the intended behavior is implemented. |

The service tests don't establish which controls a cashier can see. The UI,
device and configuration findings below come from tracing the named paths.

## Priority findings

**High** means address before enabling the affected workflow for a new shop.
**Medium** means preserve current behavior and resolve during the assigned phase.

### High · 33B and 33E — One item field makes several business decisions

[MenuItem and OrderItem](../backend_pos/prisma/schema.prisma) default
`sendToKitchen` to true. The [stocked product shortcut](../frontend_pos/src/features/admin/catalogEditor.ts)
sets it false, turns on tracking and clears packaging. The
[CSV importer](../backend_pos/src/validators/catalogCsv.ts) requires an explicit
choice. [Bulk editing](../backend_pos/src/services/catalogBulk.service.ts) can
change routing for future sales. Existing orders have their own line snapshots.

| Decision today | Dependencies |
| --- | --- |
| Automatic tickets, later additions and reprints | [Order service](../backend_pos/src/services/order.service.ts), [kitchen reprints](../backend_pos/src/services/kitchenReprint.service.ts). Prepared lines go to paper or screen. Manual additions can explicitly request kitchen printing. |
| Cost basis and margins | Prepared lines get [recipe estimates](../backend_pos/src/services/costSnapshot.service.ts). Tracked non-kitchen lines get [retail sale costs](../backend_pos/src/services/retailCost.service.ts). [Staff consumption](../backend_pos/src/services/dishAdjustment.service.ts) and [losses](../backend_pos/src/services/productStock.service.ts) also select costs using this flag. |
| Return and exchange eligibility | [Retail returns](../backend_pos/src/services/retailReturn.service.ts) require a paid, active, tracked non-kitchen sale with a sold SKU, among other checks. |
| Online payment and split refunds | An active tracked non-kitchen SKU excludes the order from [Stripe Checkout](../backend_pos/src/services/stripeCheckout.service.ts) and blocks generic manual split refunds for the [bill](../backend_pos/src/services/splitLedger.ts). |
| Catalog variants | The editor uses the flag alongside SKU, product code, tracking, daily status and activity to decide whether a variant can be added. |

**Required outcome.** Suppressing a kitchen ticket must leave the sale's cost
basis, stock, return rights and payment eligibility intact. A café can sell a
prepared drink and a packaged retail item together. Preserve the original line
decisions for cancellations, returns, reports and reprints after settings change.
Do not rewrite the catalog when applying an operating preference.

### High · 33B and 33C — The cashier still depends on restaurant data

[ManualOrderPage](../frontend_pos/src/features/admin/pages/ManualOrderPage.tsx)
loads the public customer menu, all tables and ordering settings in one
`Promise.all`. A failed table request fails the whole screen even for counter
service. An empty table list by itself is fine for takeaway. The form also
requires a customer name outside dine-in and offers a “Walk-in” shortcut.
[Order validation](../backend_pos/src/services/orderValidation.service.ts)
does allow an unnamed takeaway.

The [customer menu service](../backend_pos/src/services/customerMenu.service.ts)
uses the English category names `daily special`, `daily specials`, `special menu`
and `specials` to hide categories and filter unscheduled products. Its output
also supplies cashier search and barcode lookup. A retail category name can
therefore remove a sellable product from the register. Both that query and
[daily specials](../backend_pos/src/services/dailySpecial.service.ts) use
server-local weekdays. [Table hours](../backend_pos/src/utils/tableAvailability.ts)
use the shop timezone. The dates can disagree near midnight.

**Required outcome.** Load tables only when needed. A table outage must
leave counter sales available while dine-in must still validate an open table.
Use explicit scheduling information and the shop calendar for availability.
Keep stock checks on the server. Verify the cashier can scan an unscheduled
retail SKU in a category named Specials without exposing off-day restaurant specials.

### High · 33C and 33D — Completion can hide outstanding balances

The [status endpoint](../backend_pos/src/routes/order.routes.ts) accepts
authenticated status changes. [updateOrderStatus](../backend_pos/src/services/order.service.ts)
protects cancelled orders and unpaid split bills, but permits completing an
ordinary unpaid order. [Cashier review and confirmation](../backend_pos/src/services/payment.service.ts)
require OPEN and UNPAID. [Orders](../frontend_pos/src/features/admin/pages/OrdersPage.tsx)
also uses that combination to identify payable orders.

**Required outcome.** Keep fulfillment, kitchen progress and payment separate.
For each supported flow, either prevent closing a balance still due or provide
a visible collection path after fulfillment. Preserve the reopen path for
existing records. Check active online attempts, split bills and retries during
transitions. A served kitchen ticket does not prove payment.

### High · 33B and 33F — Receipts share the kitchen printer infrastructure

The [checkout dialog](../frontend_pos/src/features/admin/components/OrderGroupPaymentDialog.tsx)
passes a print choice after payment. [Receipt requests](../frontend_pos/src/features/admin/lib/paymentReceipt.ts)
use the payment group. The [receipt service](../backend_pos/src/services/receipt.service.ts)
reconstructs the settlement and queues the job using `KITCHEN_PRINTER_ID`.
[Other jobs](../backend_pos/src/services/printJob.service.ts) share that default.
Android's [KitchenAutoPrintService](../frontend_pos/android/app/src/main/java/com/example/posplatform/KitchenAutoPrintService.java)
handles RECEIPT and DELIVERY_SLIP as well as kitchen work. Stopping that worker
for a retail shop could leave requested receipts queued.

Separately, [order creation](../backend_pos/src/controllers/order.controller.ts)
emits a staff event for every newly created order. The
[admin listener](../frontend_pos/src/features/admin/components/KitchenAutoPrintListener.tsx)
checks kitchen mode and shows a kitchen confirmation without verifying that
a kitchen job or ticket exists. A retail sale can trigger misleading feedback.
The listener itself does not print.

**Required outcome.** Keep payment history, the decision to request a receipt,
preparation routing and device transport separate. Base kitchen notices on
actual kitchen work. Preserve the Android protocol, job claims, uncertain
delivery review and copy protection. [Kitchen mode changes](../backend_pos/src/services/kitchen.service.ts)
already check outstanding jobs, tickets and cancellations. Reuse those checks.
A print failure must never prompt another charge.

### Medium · 33C and 33G — Preserve table QR identity and legacy links

[QR generation](../backend_pos/src/services/qr.service.ts) uses the configured
[QR origin](../backend_pos/src/controllers/qr.controller.ts). Table QR codes
encode `/waiter?tableId=<uuid>` and display the table name. Shop QR uses
`/waiter` and delivery uses `/delivery`. [HomeRoute](../frontend_pos/src/routes/HomeRoute.tsx)
preserves older root links. A table QR supplies context. Availability is
checked at ordering time. Public takeaway from a table validates that table,
then the order drops the association. Dine-in retains the ID and table label.
[Delivery table detection](../frontend_pos/src/features/admin/deliveryTable.ts)
still treats an English table name as a routing rule in the admin UI.

**Required outcome.** Preserve existing QR destinations and table UUIDs.
Make delivery purpose explicit before retiring the name convention. Verify
that renaming a table preserves existing links and a closed table still rejects
a new order. Table identity must never grant payment or customer-profile access.
Generic product QR destinations are outside the current ordering contract.

## Existing configuration and ownership

| Owner | Existing source and scope | Rule for 33B |
| --- | --- | --- |
| Product | [Software identity](../frontend_pos/src/config/product.ts), [fallback profile, ordering presets and THB](../backend_pos/src/config/shopDefaults.ts) | Keep neutral assets. Table service is the fallback. Counter service suggests TAKEAWAY and zero default fees. A default does not restrict allowed order types. |
| Shop profile | [Settings service](../backend_pos/src/services/settings.service.ts), [presentation](../frontend_pos/src/shared/presentation.ts), [sidebar](../frontend_pos/src/features/admin/layout/Sidebar.tsx) | SHOP, FOOD and RETAIL affect copy, theme and navigation. Keep public, staff receipt and admin projections distinct. A branding change must not change settlement or inventory. |
| Shop operations | [Ordering settings](../backend_pos/src/services/orderingDefaults.service.ts), [kitchen settings](../backend_pos/src/routes/kitchen.routes.ts) | Reuse hours, default type, fees and PRINT/SCREEN. The two settings have separate versions. Use the existing shop transaction lock, stale-write conflict and audit pattern. There is no OFF kitchen mode. |
| Items and orders | [Schema](../backend_pos/prisma/schema.prisma), [catalog](../backend_pos/src/services/catalog.service.ts) | Preserve per-item SKU, barcode, variant, stock, modifiers, fees and routing. Existing sales retain their recorded details. A product code groups variants. It does not identify a unique individual watch. |
| Deployment | [Deployment configuration](../backend_pos/src/config/deployment.ts), [menu cache](../backend_pos/src/services/customerMenuCache.service.ts) | Keep origins, provider keys, timezone, printer IDs, cache and demo controls here. Cache and branch IDs cannot isolate businesses. Invalidate affected caches when preferences change. |
| Device | [Printer preferences](../frontend_pos/src/utils/printerSettings.ts), Android worker | Paper size, languages, browser print behavior, pairing and worker state stay device-specific. Do not infer paper delivery from payment success. |
| Demo only | [Fictional samples](../backend_pos/prisma/demo/samples.ts) | Catalog examples can suggest initial settings in demos. Never infer workflow from a sample name or copy fixtures into a real shop. |

## Contracts to preserve across the remaining phases

- **33B · Configuration first.** Start with a read-only description of the
  existing shop behavior. Separate ordering channels, preparation destinations,
  receipt choices and payment policies. An unchanged shop must behave identically
  on upgrade. An operating preset can suggest editable defaults. Keep existing
  feature access. Validate conflicts before saving. Never switch a preset by
  automatically rewriting stock, prices, roles, outstanding bills or jobs.
- **33C · Orders.** Public and manual creation share the [controller](../backend_pos/src/controllers/order.controller.ts)
  and server-side prices, item validation, stock and request retry handling.
  Preserve public hours, delivery address checks, one delivery charge per
  applicable session and item packaging for takeaway or delivery. Counter sales
  currently use TAKEAWAY. There is no separate shipment or repair lifecycle.
  Keep existing order values readable. Resolve open work before changing routes.
- **33D · Settlement.** Group open unpaid bills by dine-in table or delivery
  session, otherwise by order ID. Keep cash and staff-confirmed PromptPay
  separate from online provider confirmation. Preserve stale-total checks,
  [split tender history](../backend_pos/src/services/splitPayment.service.ts)
  and [checkout locks](../backend_pos/src/services/orderLock.ts). Test-mode
  Stripe can settle one eligible order, including its remaining split balance.
  Multi-order split bills stay cashier-managed. See [deferred payments](PAYMENT_BACKLOG.md).
  Keep provider availability independent of shop preferences. Delivery and box
  fees exist. A shop tax ID alone does not supply tax calculation rules.
- **33E · Stock and finance.** Stock decrements on order entry. Eligible
  cancellations restore tracked quantities. Ingredient estimates do not consume
  batches. Preserve [sale costs](PHASE32_COST_HISTORY.md), discounted cumulative
  refunds, return vs discard, and equal-price same-product exchanges. A retail
  return and a [cash drawer payout](PHASE15_CASH_SHIFTS.md) are separate
  records. Reconcile each once, including loyalty adjustments. Changing future
  routing must not reclassify a past sale.
- **33F · Access and recovery.** Preserve ADMIN and WAITER access. Staff can
  [enter orders](../backend_pos/src/routes/order.routes.ts) and [collect payment](../backend_pos/src/routes/payment.routes.ts).
  Admins control settings, returns, discounts, split refunds and [reports](../backend_pos/src/routes/report.routes.ts).
  Keep role checks on the server alongside operational validation.
  [Navigation](../frontend_pos/src/routes/adminAccess.ts) is not authorization.
  Include retries, stale clients and pending printer claims when testing changes.
- **33G · Cleanup.** Replace label-driven behavior before changing names.
  Consolidate duplicated order type and payment grouping decisions behind
  tested helpers. Preserve old routes, migration bytes, cache compatibility,
  Android identifiers and printer protocols.
- **33H · Regression.** Exercise a table café with mixed merchandise, a shoe
  shop with multiple sizes and a return, a watch counter with no table or
  printer, and general retail with a stock adjustment. For each, verify
  receipt availability, one charge, correct stock, permissions and matching
  sales totals after a retry. Check settings changes with open work in progress.
  Serial-number tracking, warranties and new storefronts are separate future
  requirements. Phase 35 remains packaging and handover.

## Verification and manual checks

The dedicated product test database is required for the API tests. Confirm the
target as described in [local development](LOCAL_DEVELOPMENT.md) before running
`npm run test:backend`. The suite now checks the corrected behavior for
catalog visibility and unpaid completion alongside the original sale cases.
Run `npm run test:frontend` for browser logic and type checking.

For a later device check, use only a fictional demo and test printer.

1. Scan the QR at table A, order a prepared item and confirm it stays at A,
   separate from B. Add merchandise. Check the kitchen receives only the dish.
2. Make an independent counter sale with **Print receipt** off. Check paid
   history, stock and the printer queue. Record any incorrect kitchen message.
3. From Android, request the receipt once from paid history. Check one paper
   copy, amount, tender and no extra charge. Check job history before retrying
   if the printer disconnects.
