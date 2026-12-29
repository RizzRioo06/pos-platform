# Phase 9B · Shop ordering defaults

Admins can open **Settings → Ordering defaults** to choose a starting point, edit the
values and save. Selecting a preset replaces the draft. Discard restores the last saved
values. Every order type and existing feature stays available.

| Starting point | New staff order | Delivery fee | New item box fee | Automatic hours |
| --- | --- | ---: | ---: | --- |
| Table service | Dine-in | ฿10 | ฿5 | 05:00–21:00 |
| Counter service | Takeaway | ฿0 | ฿0 | 05:00–21:00 |

Table service preserves the previous behavior for shops without saved preferences.
Both presets live in [shopDefaults.ts](../backend_pos/src/config/shopDefaults.ts).
The database stores the edited values. Changing a preset later leaves saved values alone.
A shop can also choose Delivery as the initial staff order type. Customer QR links keep
their original purpose.

## Product audit

| Area | Owner and decision |
| --- | --- |
| Software name, artwork, UI | [Product identity](../frontend_pos/src/config/product.ts) supplies POS Platform and its placeholder. [Theme tokens](../frontend_pos/src/styles/theme.css), shared components and Lucide icons are product assets. The warm palette is still shared. No client artwork is a fallback. |
| Shop identity and documents | [Shop settings](../backend_pos/src/services/settings.service.ts) already hold name, logo, contact links, receipt text, tax ID, Wi-Fi opt-in and public price visibility. Keep public, staff receipt and admin projections separate. A tax ID alone does not calculate tax. |
| Selling workflow | [Ordering settings](../backend_pos/src/services/orderingDefaults.service.ts) use the existing single ShopSettings row, with an independent revision. Hours, initial staff order type and starting fees are shop choices. Manual table overrides, item-level packaging choices and kitchen routing stay independent. |
| Shared operations | Reuse staff permissions, order identity, stock deductions, payment groups, sales reports, audit events, receipts and print-job acknowledgements. A shop preference must never bypass these checks. |
| Food service | Tables, QR menus, dishes, modifiers, daily specials, packaging and kitchen tickets remain food-service workflows. [Landing copy](../frontend_pos/src/features/customer/showcaseCopy.ts) and the restaurant home page still assume food. Move wording, images and section choices into a separate presentation preset before offering a retail storefront. |
| Retail gaps | A shoe shop needs sellable size and colour combinations, SKU or barcode lookup, per-variant stock and returns or exchanges. Counter service alone does not provide these. Keep item modifiers separate from stock-bearing variants. |
| Region | THB formatting, payment methods and English, Myanmar and Thai customer strings remain app conventions. Printer language support differs by device. Currency, tax rules and rounding need a separate end-to-end review before supporting another market. |
| Deployment and isolation | [Deployment configuration](../backend_pos/src/config/deployment.ts) controls timezone, URLs, credentials and runtime mode. Use a separate deployment, database and uploads for each real shop. Browser caches, drafts, branch IDs and demo workspaces do not provide business isolation. |
| Android and printing | [Printer settings](../frontend_pos/src/utils/printerSettings.ts) stay device-local, including transport, paper width, language and auto-print. Preserve native identifiers, bridge detection in [mediumAppPrinter.ts](../frontend_pos/src/utils/mediumAppPrinter.ts), protocol values and font notices. The legacy app-name match is for compatibility only. |
| Demo and legacy behavior | Fictional accounts and content stay in the guarded demo fixtures. [Delivery table detection](../frontend_pos/src/features/admin/deliveryTable.ts) still relies on the reserved name Delivery. Replace it with an explicit purpose in a future migration. [Older carts and receipts](../frontend_pos/src/shared/legacyBoxFee.ts) retain the historical fallback when the amount is missing. An explicit zero always wins. |

No new source import, import exception, client asset, billing rule, feature restriction or
agency access path was added. A future agency portal needs explicit shop authorization
and an audit trail. It cannot rely on a browser-selected shop ID.

## Behavior and upgrade

- Apply migration `20261227000200_shop_ordering_defaults` after the Phase 9A migration,
  regenerate Prisma Client and release the API before the matching frontend. Existing
  items, orders and profiles require no backfill. Refresh old browser tabs before changing
  fees. The old checkout assumes ฿10 and can receive a conflict after a change.
- Staff read `GET /api/v1/settings/ordering`. Only admins can PATCH. The revision check
  rejects stale writes with `ORDERING_CHANGED`. A real change records the actor, changed
  field names and new revision. A no-op leaves the revision alone.
- Hours use the deployment timezone and 24-hour HH:mm values. Opening is inclusive,
  closing exclusive. An earlier closing time means the following day. Two midnights
  mean all day. Automatic tables and public ordering use the schedule. Manual table
  overrides take priority. The existing demo exception allows public orders without
  a table outside these hours. Staff can still enter counter sales.
- A new menu item starts with the configured box fee. Packaging is opt-in per item and
  applies per unit for takeaway and delivery. Existing items keep their own prices.
  Direct database inserts still have the historical schema fallback. Use the menu service.
- Public delivery checkout fetches only the fee from `GET /api/v1/settings/delivery-fee`.
  A live unpaid session with a positive fee gets a zero quote for additional orders.
  The server rechecks the quote under the order lock. A mismatch rolls back the sale
  and requires review. Uncertain retries retain their original request and key.
  Staff may override the fee when entering a manual order.

## Manual checks on the fictional local demo

1. Open [Admin settings](http://localhost:5175/admin/settings) and note the existing
   values. Try Counter service, then Discard. Try it again and save. Reload and open
   New order. Expect Takeaway selected and all three modes available.
2. Set an overnight schedule and a new item fee of ฿3.50. Check the hours on an
   automatic table, then manually close it and scan its QR. The closed message should
   respect the override. Check that a new item offers ฿3.50 and an existing item is unchanged.
3. Review a delivery checkout in a fresh session. In another tab change the fee and save.
   Submit the old quote. Expect a review prompt and no sale. Confirm again and verify
   one sale. Add a second order to the same unpaid session and check for one delivery fee.
4. On a test Android device with a test printer, check a kitchen ticket and a paid receipt.
   Verify item quantities, packaging, a single delivery charge, total and shop identity.
   Reprint the receipt and compare it with the original. Restore the local demo settings
   and table override when finished.

## Local verification

On December 27, 2026, 120 backend tests and 197 frontend tests passed with no skips.
Build, frontend lint, import checks and the Prisma schema comparison passed. The local
demo login returned HTTP 200, its public delivery quote returned ฿10 and the private
settings endpoint returned HTTP 401 without authentication. Only the dedicated local
test and fictional demo databases received the migration. Browser acceptance and
physical Android and printer checks remain manual.
