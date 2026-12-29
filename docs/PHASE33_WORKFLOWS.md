# Phases 33B–33H · Operating one shop

An administrator can edit **Settings → Ordering → Ordering defaults**.
Existing shops keep their saved fees, hours, catalog, branding and payment
history. All five new switches start on when upgrading. Changing the brand or
loading a different logo never applies an operations preset.

## 33B · Choosing defaults

The two full presets below are now under **Replace all ordering defaults**.
Use the [Phase 36 workflow suggestions](PHASE36_WORKFLOWS.md) to keep hours,
fees, receipt selection and payment choices while switching service styles.

| Workflow | Table service | Counter service | Mixed café and retail example |
| --- | --- | --- | --- |
| Starting order | Dine-in | Takeaway | Choose either |
| Table orders and table QR | On | Off | On |
| Automatic kitchen tickets | On | Off | On, with prepared items selected individually |
| Print receipt selected at checkout | On | Off | Shop choice |
| Staff cash and PromptPay | Both on | Both on | Shop choice |
| Default delivery and new item box fees | ฿10 and ฿5 | Both zero | Shop choice |

A preset fills in the draft, including the standard hours of 05:00 to 21:00.
Review the draft before saving. **Discard** restores the saved values.
To change just one preference, edit its checkbox directly. A second admin
saving an older draft receives a conflict and must reload the saved values.

For a shoe or watch shop, choose **Retail** and review the stocked product
option in the catalog. Assign a SKU and stock to each sellable variant. A
counter sale uses the existing TAKEAWAY order type and **Use walk-in customer**
shortcut. Switching presets does not convert existing products or rewrite fees.
Check existing records before selling. In a café, leave automatic tickets on
and mark only the prepared lines for the kitchen.

## 33C · Order lifecycle and QR codes

- Only dine-in loads the table list in the cashier. A table lookup failure
  offers a retry while counter and delivery ordering stay available.
- Turning off table ordering stops new dine-in and table QR orders, including
  takeaway from a table QR. It leaves non-table ordering available. Existing
  bills remain accessible. The default staff order cannot be dine-in when off.
- A new table can represent a delivery QR. The choice is fixed at creation so
  renaming the table cannot redirect printed codes. Normal codes retain the
  table UUID. A delivery link uses the existing delivery destination.
- An ordinary unpaid order must be paid or cancelled before closure. A status
  request that would complete it returns HTTP 409 with PAYMENT_REQUIRED.
  An old completed unpaid order can still be reopened through the authenticated
  status endpoint, then reviewed and paid. Review the full group before collecting.
  Kitchen progress and money remain separate.

## 33D–33F · Settlement, inventory and safeguards

The staff checkout rules cover normal and split collection. At least one
staff tender must remain available. Finish open split bills before changing
accepted tenders. The server rechecks the chosen method under the same lock
used by collection. A stale payment attempt triggers a fresh review. A return,
refund, payment already recorded or verified provider event keeps its own rules.
Staff PromptPay means a verified transfer. Stripe remains test-only, separately
configured, with the existing single eligible order and retail return safeguards.

Automatic kitchen routing is saved on each order. New lines on an older order
follow that order's choice. Pending kitchen work remains intact. The setting
does not change the item preparation flag, price, packaging, stock tracking,
cost estimates, return rights or Stripe guard. Suppressed orders do not
generate kitchen tickets, automatic kitchen notices or kitchen reprints.
Manual additions cannot request a kitchen ticket on such orders.

The receipt preference preselects a checkbox. Staff can override it for a sale,
review the payment and print later. Leave **Android background printing** running
if the device handles receipts or delivery slips. Its existing service and
printer ID support several job types. This change does not require a second
worker or a new pairing. Check receipt history and the paper tray after an
interruption. Never collect the payment again to get a receipt.

## 33G · Schedules, storage and compatibility

Use **Categories → Edit → Sell items only on days selected in Daily Specials**
for scheduled categories. Assign each item to the required days in **Daily Specials**.
A scheduled category without assignments has no sellable items. Uncheck the
setting for ordinary stock. Product availability no longer depends on the
category's English label. Both the weekday query and the cache use shop time.
The API checks the schedule again when creating an order or adding a catalog
line. An old cart may need a refresh.

Migration `20261229000200_workflow_preferences` adds eight Boolean columns.
It preserves original records and does not change previous migrations.

| Record | New fields and API |
| --- | --- |
| ShopSettings | `tableOrdering`, `automaticKitchen`, `printReceiptByDefault`, `acceptCash`, `acceptPromptPay`. Staff GET and admin PATCH at `/api/v1/settings/ordering` use the existing ordering version. Omitted switches keep their saved values. |
| Order | `automaticKitchen` defaults to true for old orders. The server sets it for new ones. A nonempty `/api/v1/payments/:orderId/review` includes the staff payment choices and receipt preference in `checkoutRules`. |
| Table | `deliveryLink` is set on creation. The upgrade recognizes existing Delivery rows once, ignoring case and surrounding spaces. |
| Category | `scheduledOnly` is editable. The upgrade recognizes Daily Special, Daily Specials, Special Menu and Specials for empty categories or categories with prepared, daily or scheduled items. Existing retail-only categories with no schedule remain ordinary. |

Review mixed legacy categories before opening a register. Scheduling applies
to the entire category. Move everyday merchandise into an ordinary category
if it shared a scheduled one. Review any legacy Delivery table that was meant
for dining. Preserve its old records and create a normal table with its own QR
if needed. Check printed destinations before replacing codes.

## 33H · Verification

The [original audit](PHASE33A_WORKFLOW_AUDIT.md) records the behavior before
these changes. The [workflow checks](../backend_pos/tests/api/workflowBoundaries.test.ts)
now assert the corrected behavior. Coverage includes printer-free retail,
mixed kitchen routing, historical order behavior, staff tender changes, an
unpaid completion attempt, QR purpose, shop midnight, stock returns and
receipt retries. Frontend coverage includes the cashier, settings drafts,
payment dialog and reprint selection. See [package checks](PHASE35_READINESS.md)
for the remaining hands-on checks.
