# Phase 37 — Reliable bills, shop days and maintainability

37B–37E implement the priority fixes from the [Phase 37A audit](PHASE37A_CODEBASE_HEALTH.md).
The audit records the original behavior. This page describes the updated package.

## Upgrade order

1. Confirm the existing deployment's `SHOP_TIME_ZONE` matches the shop. The
   browser gets this value from the existing staff ordering settings endpoint.
2. Update the API on all instances before updating the web clients. Avoid
   mixing old and new order writers across midnight. An older API can ignore
   the new day filter. Existing clients can keep using timestamp filters.
3. Refresh the staff clients. Rebuild Android for the native **Switch shop**
   wording. The plugin name, device settings and printer protocol are unchanged.

There are no new migrations, settings, environment variables or dependencies.
Existing order numbers and accounting records remain as stored. No storefront,
payment provider, live deployment or customer site changes are included.

## 37B — Order and payment review

- The [session rules](../frontend_pos/src/features/admin/lib/orderSessions.ts)
  group open orders only by a real dine-in table ID or delivery session ID.
  Missing IDs and counter sales open by order ID. Identical names cannot
  combine bills. Paid receipts still use the payment ID. Existing kitchen
  reprint reviews keep their device storage keys.
- The day card shows **Open orders on this day** for groups that can span days.
  This amount includes the displayed open orders before split collections.
  **Review full bill** loads the complete server group. Continue split payment
  uses its recorded tenders and remaining balance. A payment can therefore
  include an earlier order that is outside the date filter. Payment review
  still checks the current order IDs and total before settlement.
- [Order history and detail](../frontend_pos/src/features/admin/lib/useOrderHistory.ts)
  replay live changes received during a refresh. Duplicate creations are
  ignored, older updates cannot reopen a paid order, and superseded responses
  cannot overwrite a newer selection. A failed fetch shows a retry action.
  Pagination rejects cursor cycles and deduplicates overlapping rows.

## 37C — Dates and order numbers

- Staff GET `/api/v1/orders?shopDay=YYYY-MM-DD` selects creation times from
  shop midnight up to, and excluding, the next shop midnight. It cannot be
  combined with `startDate` or `endDate`. The older inclusive timestamp
  range remains available. Sale and settlement timestamps remain separate.
- [Order numbering](../backend_pos/src/services/orderNumber.service.ts) uses
  the same instant as creation. Under the daily transaction lock, the next
  number follows the highest numeric suffix for that prefix, including
  historical numbers created in another time zone. This handles gaps and
  sequences beyond 999. No existing orders are renumbered.
- Expense list, creation, update and correction responses include
  `accountingDay`. Manual expenses keep their stored UTC calendar label.
  Inventory purchases follow the shop's local date. Editing a restock on the
  same accounting day preserves its purchase time. Choosing another day moves
  it to that shop midnight. Historical restocks near midnight can consequently
  appear on a different report day from earlier server-local reports.

## 37D — Code and contracts

Payment review returns detailed orders. Single and group confirmations use
[typed payment summaries](../frontend_pos/src/api/paymentApi.ts) and split
results account for their smaller payload. Errors have a separate shape.
Order validation uses the API input types and Prisma results. Removed unused
backend bindings while retaining inventory expense writes. The additional
backend unused declaration check now passes.

The read-only TypeScript inventory went from 68 to 44 explicit `any` types
in API source, and from 20 to zero in web source. The optional frontend
`--noUncheckedIndexedAccess` diagnostic still reports 201 issues across the
project. It is outside the configured build. The audit found no dependency
safe to remove. The unreferenced CollapsibleSection remains available for
reuse. Printer internals and unrelated large screens were left intact.

## 37E — Workload measurements

The Tables page uses `GET /api/v1/orders?view=tableSummary` with its existing
open and unpaid filters. The projection carries IDs, order type, status,
payment status, total, split bill ID and active tender amounts. It omits
items, notes and customer details. The page groups rows once and subtracts
recorded shares. Other callers still receive full rows by default.

| Fictional rows | Pages of 200 | Full JSON bytes | Table summary bytes | First 15 cards in JSDOM |
| ---: | ---: | ---: | ---: | ---: |
| 201 | 2 | 150,040 | 36,274 | 9 ms |
| 1,001 | 6 | 747,096 | 180,530 | 11 ms |

The database probe measured serialized service results for one delivery
session with no line items. A separate React test measured a retry through
rendering the first 15 distinct table cards with mocked data. These local
samples exclude network and physical device performance.

| Lines per cart, two simultaneous registers | Database calls before | After | Shop lock round trips after |
| ---: | ---: | ---: | ---: |
| 1 | 43 | 43 | 0 and 14 ms |
| 10 | 115 | 61 | 0 and 15 ms |
| 50 | 435 | 141 | 0 and 41 ms |

The probe counted PostgreSQL driver calls for two simultaneous takeaway
orders with distinct products, no options, no stock tracking or preparation.
Lock timings include the query round trip. The [validator](../backend_pos/src/services/orderValidation.service.ts)
loads products and active modifier rules together. Per-line choices and
required options are still checked. Final stock and catalog checks, costs,
printing and order insertion remain in the locked transaction. These samples
do not establish a throughput target or justify changing indexes or locks.

## Verification and remaining hands-on checks

Run the [isolated test setup](LOCAL_DEVELOPMENT.md) before database tests.
The final run passed 231 backend tests, 316 frontend tests and 37 offline
Android debug unit tests. The backend and web type checks, lint, product
audit and local demo web build passed. Eight backend tests also passed
with a Los Angeles server and New York shop, including both daylight-saving
transitions. See the [database tests](../backend_pos/tests/api/orderHistory.test.ts)
and [live update tests](../frontend_pos/tests/orderHistory.test.mjs).

Use only a disposable local shop for the remaining checks.

1. **Restaurant.** Open a table, add two orders and record one split share.
   Confirm the Tables balance and full review agree. For a bill spanning
   midnight, check the day card against that day's orders and the review
   against both days. Repeat with a delivery session.
2. **Retail.** With tables and automatic kitchen tickets off, make two
   counter sales. Refresh a second register while submitting. Each sale
   should appear once and paying one should leave the other open.
3. **Mixed and recovery.** Sell one prepared and one stocked item. Disconnect
   the test register, change the history date and reconnect. Retry should
   restore the correct day without sample data or duplicate rows. Verify
   the stock movement once and the prepared item on the kitchen ticket.
4. **Dates.** Use a device in another time zone. Compare the order number,
   history date, detail time and report around shop midnight. Save a manual
   expense and edit a restock amount. Check both days in expense reports.
5. **Android and printing.** On a test selector build, verify **Switch shop**
   in the menu and native picker. With a test printer, print the paid receipt
   and deliberately reprint one kitchen ticket. Verify one copy per action
   and the expected language, totals and item routing.

The broader [Phase 35 checklist](PHASE35_MANUAL.md) remains separate.
