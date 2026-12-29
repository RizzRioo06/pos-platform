# Phase 39 — Checkout performance and staff order search

## What changed

- [Option validation](../backend_pos/src/services/orderOptions.ts) loads the
  requested add-ons, product assignments and modifiers once per cart. Each
  line still checks its own allowed choices and group limits. Nothing is
  cached between requests. Older retry keys that depend on the enriched
  catalog payload retain per-line option queries to preserve result ordering.
- [Catalog lines](../backend_pos/src/services/orderCatalogLine.ts) share
  pricing and persisted sale details between new orders and later additions.
  The order service still owns the transaction, shop lock and print queue.
- [Stock operations](../backend_pos/src/services/orderStock.ts) aggregate
  requested units by product against the catalog already read under the lock.
  Each guarded decrement returns its resulting balance directly. Repeated
  lines still record separate movements. Selling the last unit updates
  availability, and cancellation can restore it.
- [Order list helpers](../frontend_pos/src/features/admin/lib/orderList.ts)
  separate section selection, search and pagination from the screen. The
  15-minute name search window now follows each order's creation time. A
  newer order in the same session cannot extend an older name match. Active
  searches update on the page's existing 30-second clock and on focus.
  Order and delivery codes stay searchable. This filter only affects search
  matches. It does not remove names from records or change access permissions.

## Local measurements

The [workflow tests](../backend_pos/tests/api/workflowConsistency.test.ts)
count PostgreSQL driver calls in a dedicated local test database. Each line
in the first three cases uses the same fictional product with one add-on,
one modifier and a separate note.

| Work measured | Before | After |
| --- | ---: | ---: |
| Validate 1 configured line | 6 | 6 |
| Validate 10 configured lines | 42 | 6 |
| Validate 50 configured lines | 202 | 6 |
| Create a tracked sale with 3 lines for one SKU | 45 | 41 |

The first three rows measure validation alone. The last row compares the
same checkout immediately before and after the stock change. It includes
order creation and sellout, excluding the later retry and cancellation.
The test checks balances of 50, 48, 41 and 0, then 50 after cancellation.
These counts do not predict production latency or throughput.

The full local run passed 236 backend and 320 frontend tests. Both type
checks, lint, the product audit and the local demo build passed. No schema,
environment, hardware protocol or storefront changes are required. Keep
the [Phase 38 upgrade order](PHASE38_WORKFLOW_CONSISTENCY.md) when updating
from earlier versions.

## Remaining hands-on checks

Use the [isolated local setup](LOCAL_DEVELOPMENT.md) with fictional data.

1. **Restaurant and mixed sale.** On a test Android register, add the same
   prepared item twice with different choices and notes, plus a retail item.
   Compare checkout, kitchen ticket and receipt. The kitchen should receive
   both prepared lines with the right choices and no retail item.
2. **Retail.** With two units in stock, sell both on separate lines. Verify
   the last unit becomes unavailable on refresh at a second register.
   Cancel the unpaid sale. Confirm two units return and the movement history
   contains two sales and one reversal.
3. **Orders.** Search for a recent fictional counter or delivery customer.
   After 15 minutes, refocus the screen. The old name should stop matching
   while the order code still works. With 16 open counter bills, settle the
   only bill on page two from another register. Page one should reappear.
