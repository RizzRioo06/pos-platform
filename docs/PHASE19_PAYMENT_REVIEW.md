# Phase 19 · Stripe payment review

An admin in the [isolated Stripe Sandbox demo](PHASE18_STRIPE_SANDBOX.md)
can open **Orders → Stripe Sandbox · Payment review**. The panel starts
collapsed and loads on demand. It uses the existing demo runtime and staff
login. There is no new navigation section, deployment flag, database migration
or dependency. Restart the demo API and update the web client together.

## Reviewing a bill

1. Start with **Open or pending**. This includes open sessions after a card
   decline, checkouts awaiting confirmation and unsettled refunds, across
   all dates. Never collect a second payment while a checkout is active.
2. Choose **Refund history** for an earlier return or **All checkouts** for
   a completed or cancelled checkout. Enter an exact order number or a saved
   Stripe session, payment intent, charge or refund ID. Use an order number
   if the missed event contains a reference the POS has never seen. Never
   paste keys or a Checkout URL into search.
3. **Refresh list** reads the POS database. **Check Stripe** contacts the
   sandbox for one bill. It checks the saved active session and reads refunds
   on a settled payment. It never starts a checkout, expires a session,
   retries a refund or moves money. An order disappears from the default list
   once it has no outstanding checkout or refund. The result stays visible.
4. **Open order** shows the original attempts and transaction references.
   If checkout creation lost its response before the session ID was saved,
   use **Refresh payment** in the order to recover the original idempotent
   request. On a paid order this button also checks for missed refunds.
   **Retry same refund** is a separate, explicit action for an unresolved
   submission. Check the sandbox Dashboard first if the outcome is unclear.
5. Check Stripe again after a connection failure. A missing refund in a
   response never releases the reserved balance. Follow the existing
   [refund recovery guidance](PHASE18_STRIPE_SANDBOX.md#what-happens-to-an-order)
   for old or unresolved requests. Reconciliation is manual. Keep the signed
   webhook listener running.

Each row shows the latest checkout amount in THB. An older reference can find
the same order after a retry. A later payment to staff is labelled separately.
The list is ordered by order creation, newest first. It is not a sales report.
Refunds recovered after a missed notification follow the existing reporting
rule and count on the shop day the POS records success.

## API

Both routes require an admin bearer token and an enabled sandbox. Amounts
use integer satang. Ordinary runtime responses are unchanged. Enabled demo
runtime responses include only the additional boolean `stripeSandbox`.

- `GET /api/v1/stripe/admin/review` accepts `filter` (default `unresolved`,
  or `refunds` or `all`), `search` and a one-based `page`. The response contains
  up to ten orders and `hasMore`. It omits customer details and raw provider IDs.
- `POST /api/v1/stripe/admin/:id/check` takes `{attemptId}` and returns the
  admin payment view. Stale or closed unpaid attempts are rejected. Remote
  calls happen before acquiring database locks. The SDK reads the
  [refund list](https://docs.stripe.com/api/refunds/list?lang=node) for the
  saved intent across all pages. The server verifies the charge and intent,
  applies refund changes together and processes reversals before replacements.
  Repeating a check cannot create another sale or count a refund twice.

## Manual acceptance

1. Leave a fictional Checkout open. In a separate admin window find it in
   **Open or pending** and check it. The session must remain usable.
2. Cancel and retry the same order, then pay with a sandbox card. Search
   **All checkouts** using the earlier session ID. Expect one order and both
   attempts in its details. Check twice and verify one paid entry in Reports.
3. In the sandbox Dashboard, refund part of a fictional card payment while
   the local listener is stopped. Restart the listener. Check the order from
   **All checkouts**, then find it in **Refund history**. Verify the returned
   amount, remaining balance and Reports. Refresh again to confirm no duplicate.
4. Confirm the panel is absent for waiters. On a narrow phone screen, verify
   the filters, status and order link wrap without horizontal scrolling.

This phase changes no Android or printer commands. For a physical regression
check, reprint a fictional paid order once on a test device. Checking Stripe
itself should produce no receipt, drawer action or kitchen ticket.
