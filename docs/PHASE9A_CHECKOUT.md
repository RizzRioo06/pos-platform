# Phase 9A checkout and receipt checks

Use the [local demo](DEMO_LOCAL.md) with fictional orders and simulated payments.
Open [staff login](http://localhost:5175/login) in two windows. Use the displayed
credentials. Keep the printer worker off until the last check.

1. **Stale bill.** Review payment for a new order in window A. Add an item in B.
   A must show the updated total or request a fresh review. Confirm once. Refresh
   both windows and check that the extra item was charged once and paid edits are unavailable.
2. **Separate receipts.** Enter two orders for one table and settle them together
   in cash. Start a new order at the same table and settle it via simulated
   PromptPay within the same minute if possible. Open paid history. Expect two
   payment groups. The first contains both original orders and the second only the new order.
3. **Cancellation.** Note a tracked item's stock. Order two units, cancel the unpaid
   order and refresh both windows. Stock should return to its starting value. In
   screen mode, check that the kitchen can acknowledge the cancellation.
4. **Android and printer.** Use the [demo Android setup](DEMO_LOCAL.md#optional-android-demo)
   and a dedicated test printer. Reprint the first payment from Orders and the second
   from Order Detail. Check the DEMO marking, item names, quantities, totals,
   payment method and cash change. Each request should produce one correct receipt.

## Engineering notes

Apply the additive migration `20261227000100_payment_identity_and_audit` before
starting this version. Deploy the API before the updated browser client. The client
now sends a receipt anchor and printer settings. The API loads all paid lines for
the payment, including orders outside the current view. An old API cannot expand
that request. Refresh existing POS tabs after an upgrade.

- Payment, bill edits, cancellation, table deletion and kitchen routing share the
  shop transaction lock. This assumes one database per shop. Check contention under
  representative peak traffic before a larger rollout.
- New payments have a UUID. Older orders without one reprint individually. Historical
  product names fall back to the current catalogue when no saved name exists.
- Sales reports and dashboard revenue use the shop-local payment date, falling back
  to creation time for older paid rows without a payment time. Order tracking still
  uses creation dates. A bill crossing midnight can appear on different days in those views.
- Audit events are stored in the same transaction as order creation, item edits,
  fee changes, status changes, cancellations, payments and table deletion. Events
  record staff IDs when available. There is no audit viewer in this phase.
- No new source import or changes to historical migrations, Android identifiers or
  hardware protocols. The guarded demo reset includes the new audit table.

## Local verification

On December 27, 2026, 117 backend tests and 194 frontend tests passed without skips.
Build, lint, import checks and the Prisma schema comparison passed. Only the isolated
product test database and the local fictional demo received the migration. Browser
acceptance and physical device checks above remain manual.
