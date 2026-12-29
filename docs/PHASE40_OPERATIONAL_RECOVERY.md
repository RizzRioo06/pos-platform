# Phase 40 — Operational recovery

## When an operation is interrupted

| What staff see | What to do |
| --- | --- |
| No confirmation after taking a payment | Wait for the register to check the bill. If the check fails, reconnect and choose **Refresh unpaid orders**. Never collect again on the strength of a timeout. |
| The original order is marked paid | Check the recorded tender and **Receipts** in paid orders. Inspect the printer before requesting a copy. A recovered payment does not automatically print. |
| The bill is still open | Compare the recorded shares, balance and actual cash or QR transfer. Resolve any discrepancy before explicitly confirming another payment or return. |
| A later item addition times out | Review the refreshed bill and kitchen ticket. Only add the item again after confirming it is missing. The client does not replay the request. |
| Table balances are unavailable | Use **Retry**. Check the bill on the server before accepting money. |
| A ticket was sent but delivery is unclear | Check the original device, paper and queue first. An expired lease alone does not establish that paper was never printed. Use the existing receipt or kitchen reprint review. |

## Implementation

- [Payment review](../backend_pos/src/services/payment.service.ts) checks the
  original order's eligibility in the same database snapshot as the group.
  A paid, cancelled or completed anchor returns an empty review. A later
  seating at the same table must be opened from its own order.
- [Staff payment recovery](../frontend_pos/src/features/admin/components/OrderGroupPaymentDialog.tsx)
  uses the existing review endpoint after a timeout, missing response or
  server error. If the original order is absent, it checks that exact order
  via `GET /api/v1/payments/:orderId` before reporting it paid. An empty
  review alone cannot confirm payment. Split shares and returns use a fresh
  review as well. A read failure leaves collection controls unavailable.
- [Order snapshots](../frontend_pos/src/features/admin/lib/useOrderHistory.ts)
  reload after connection gaps. Updates arriving during a read are applied
  to the returned snapshot. Tables combines bursts of activity and refreshes
  the existing open, unpaid table summary. A failed read no longer suggests
  that every table is empty.
- [Legacy printer polling](../backend_pos/src/services/printJob.service.ts)
  respects device ownership when selecting, dispatching and returning jobs.
  A different device cannot pick up a dispatched or received ticket by
  waiting for its lease to expire. Eligible queued and retrying work can
  transfer after expiration. Each worker should have a distinct device ID.
  Anonymous legacy workers cannot be distinguished from one another.
- The register uses a 30-second timeout for order list pages, additions,
  payment review, group confirmation and split writes. Sending a print job
  uses 15 seconds. A timeout ends the client's wait. It cannot undo a
  transaction that has already committed.

Update the API first, then refresh staff clients. No new schema, environment
variables, dependencies, payment providers or device protocol changes are
required. The system still requires connectivity to confirm an order or
payment. No offline write queue was introduced.

## Verification

The local run passed 238 backend, 322 frontend and 37 Android debug unit
tests with no skips. Type checks, lint, the local demo web build and the
product audit passed. See the [isolated setup](LOCAL_DEVELOPMENT.md).

- [Payment tests](../backend_pos/tests/api/atomicPayment.test.ts) reproduce a reused
  table. [Register tests](../frontend_pos/tests/atomicPayment.test.mjs) cover
  lost responses, a failed status read, a recorded split share and an
  explicit retry without an automatic second charge or print.
- [Workflow tests](../backend_pos/tests/api/workflowConsistency.test.ts)
  interrupt kitchen routing after the stock write and verify rollback before
  one clean retry. They also race a payment against adding stock to the bill.
- [Printer tests](../backend_pos/tests/api/concurrencySafety.test.ts) exercise
  two device IDs, legacy polling, lease expiry and acknowledgement ownership.
  [History tests](../frontend_pos/tests/orderHistory.test.mjs) cover reconnects,
  overlapping reads and missed events.

## Remaining manual checks

Use two registers connected to the **same disposable local test shop**, a
test Android device and a test printer. Use fictional orders and simulated
tenders only.

1. **Restaurant.** Open the same bill on both registers. Disconnect one,
   settle the bill on the other and start a new seating. Reconnect. The
   old payment dialog must never offer the new seating for collection.
2. **Retail.** Race adding a tracked item against confirming the original
   total on the other register. Check that a changed bill requires review
   or that the settled bill rejects the addition. Verify stock and receipt.
3. **Split payment.** Interrupt the connection immediately after confirming
   one share. Reconnect and compare the recorded shares on both registers.
   Verify the original share appears at most once and no automatic copy prints.
4. **Mixed shop and printing.** Add a prepared item and a stocked product.
   Interrupt the test printer during a ticket, then reconnect it. Check
   both the paper and the queue before any reprint. Confirm only the prepared
   item reached the kitchen and both products appear on the final receipt.
