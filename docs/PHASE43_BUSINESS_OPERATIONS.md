# Phase 43 · Business operations

## 43A · What the audit found

A single shift can span table orders, product sales and mixed baskets. Testing each endpoint separately missed a refund unit mismatch and a stale return form. The [business day test](../backend_pos/tests/api/businessDay.test.ts) now follows one fictional shift from receiving stock through closing. Component tests exercise the staff controls at the same boundaries.

| Area | Reproduced problem | Change and evidence |
| --- | --- | --- |
| Tables | Deleting a table detached its unpaid orders. During a change of selection the old QR image could appear beneath the next table name. | [Keep unpaid groups together](../backend_pos/tests/api/workflowBoundaries.test.ts), including legacy completed balances. [Select a remaining table and match the preview to its source](../frontend_pos/tests/catalogEditor.test.mjs). |
| Catalog | A single edit could drop tracking or change a committed SKU. Deleting a daily item could erase its stock ledger. | [Guard individual edits and removals](../backend_pos/tests/api/catalogBulk.test.ts) under the same shop lock as checkout. Block changes that conflict with open orders, completed unpaid balances or outstanding purchase quantities. Archive items with sales or stock history through **Bulk actions**. An unused daily item and its linked option can still be deleted together. |
| Split refunds | Receipts report satang. The dialog sent 4,010 as the remaining baht on a ฿40.10 share, so the server rejected the refund. | [Convert the balance to baht](../frontend_pos/tests/atomicPayment.test.mjs) before submitting. Preserve confirmed success if the history reload fails. The server still compares the current balance before accepting any refund. |
| Retail returns | The update sent to other registers omitted the return. A cashier could keep a previous confirmation after the quote changed. | [Publish the updated order and return history](../backend_pos/tests/api/retailCatalog.test.ts) to staff without cost fields. [Require fresh confirmation](../frontend_pos/tests/catalogEditor.test.mjs) when the returned quantity changes. Reload conflicts and uncertain saves without resending. |
| Reports | ฿0.10 cash plus ฿0.20 PromptPay produced a daily API value of 0.30000000000000004. | [Add the amounts using decimal arithmetic](../backend_pos/tests/api/reportService.test.ts) and compare the result with the sales summary. |

## 43B–43F · Verified shift

All amounts are in baht. Recorded PromptPay transfers were simulated. The test compares the change in reports against a baseline and checks drawer movements separately.

| Step | Operation | Expected result |
| --- | --- | --- |
| 43B · Opening | Receive four pairs in each size. Repeat the size 37 receipt. A waiter attempts to open a shift, then an admin opens with 100 and repeats the request. | Four per size, waiter rejected, one drawer with 100.00. |
| 43C · Table | Two orders of tea at 30.15 each. Retry the customer order. Add one extra tea and submit its cancellation twice. Take 40.10 cash and 20.20 PromptPay. Refund 10.00 from the cash share. | Two teas sold. The partial payment enters the drawer before gross sales. The paid receipt stays 60.30, the cash share has 30.10 refundable and the drawer holds 130.10. |
| 43D · Retail | Two size 37 pairs at 80 each, less 10 total. Receive 200 cash. Restock both originals, refund one and exchange one for size 38. | Change 50.00. A retail refund of 75.00 affects net sales. Enter the physical payout once in **Cash drawer**. The exchange refunds zero. Sizes 37 and 38 finish this step at four and three. |
| 43D · Mixed | Sell another tea and size 38 pair by PromptPay. | Only tea appears in the kitchen job. Receipt 110.15. Stock ends at five teas, four size 37 pairs and two size 38 pairs. |
| 43E · Close | Review the four orders, receipts and six drawer movements. | Gross after discounts 320.45, refunds 85.00, net 235.45. Cash 190.10 plus PromptPay 130.35 matches gross. Opening 100.00 + cash 190.10 − payouts 85.00 = 205.10 counted, zero variance. |
| 43F · Recovery | Race two final shares, replay a payment and return, repeat the payout and close, and attempt closing from a snapshot taken before the mixed sale. | One final share succeeds. The server rejects stale or conflicting writes. Replayed requests create no extra movements. The cashier must refresh before closing. |

## 43G · Verification and handover

All 625 automated tests passed, including 254 backend tests, 334 frontend tests and 37 Android unit tests. The backend suite passed twice. Both TypeScript checks, frontend lint, the demo build, the product audit and the whitespace check passed.

The API suite used the dedicated local product test database with Redis disabled. Frontend tests used simulated browser components and the Android unit tests ran offline in demo mode. No live payment, customer infrastructure or physical printer was involved. No new migrations, dependencies, environment settings or feature restrictions are required. Keep the API and staff clients on matching versions.

The related Phase 44 admin work is limited to the drawer and refund screens. [Drawer tests](../frontend_pos/tests/cashShifts.test.mjs) cover a failed historical lookup. **Refresh drawer** keeps the chosen shift and page. **Back to current drawer** explicitly leaves history. Staff guidance now distinguishes automatic split cash adjustments from manual retail payouts.

### Phase 44 checkpoint

The drawer form previously unlocked after a timeout followed by a rejected retry.
The second response could leave the first save unresolved. The form now requires
a refresh in that case. Staff can still correct a validation error on the first
attempt. All seven drawer component tests, frontend type checking and targeted
lint passed. These focused checks follow the full Phase 43 run above.

The receipt dialog now preserves confirmation when a print request was queued
or a stalled job was closed but the next history read failed. A lost write
response still shows an uncertain outcome. Refreshing only reads history.
All 18 focused payment and drawer tests, frontend type checking and targeted
lint passed. On a test printer, check that a refresh after interrupted history
does not print an extra copy. A queued job does not prove paper was printed.

Still pending for Phase 44 is a phone and desktop check of the drawer recovery
instructions and the refund guidance. In the isolated demo, interrupt a movement
response and verify the same request can be retried. If the retry is rejected,
check that only **Refresh drawer** is offered. Verify activity before making a
new entry. The [navigation follow-up](PHASE44_ADMIN_NAVIGATION.md) covers staff shortcuts and mobile recovery.

## Manual checks still pending

Use a [local demo](DEMO_LOCAL.md) with fictional products, two staff sessions, an isolated Android test device and a test printer. Use simulated tenders only. Compare changes in totals if the demo already contains sales.

1. **Table QR and history.** Switch quickly between two tables on a phone. Scan each preview and check the destination table. Try deleting a table with an unpaid order. Confirm the bill remains intact. Delete an unused table and check the remaining preview.
2. **Restaurant and receipts.** Repeat the table step above. Hand over simulated change of ฿9.90 from ฿50. Record the ฿10 split refund once. Verify the original receipt, refund copy, remaining ฿30.10 and automatic drawer adjustment.
3. **Retail and two registers.** With table ordering and automatic kitchen routing off, scan both sizes and open the paid sale on two registers. Tick the confirmation on one register without saving. Record the return once on the other register. Check the first register updates and clears its checkbox. Verify the exchange and one manual retail payout. Interrupt a test save response and inspect the sale before any further action.
4. **Mixed and physical printing.** Restore table and automatic kitchen settings for a prepared tea and a non-kitchen shoe. Check the printed kitchen ticket contains only tea and the receipt contains both items. Reprint a copy and confirm unchanged stock and drawer totals. Repeat a retail receipt with kitchen printing off on Android.
5. **Closing and reconnect.** Open the close dialog before a second register settles the mixed sale. Verify stale close is refused. Refresh, recount and compare with the table above. Interrupt a closed-shift lookup, reconnect and retry. The same read-only shift should appear until you choose the current drawer.

Record the device, browser or Android build, printer model, result and a short reproduction for failures. Restore the starting demo settings when finished.
