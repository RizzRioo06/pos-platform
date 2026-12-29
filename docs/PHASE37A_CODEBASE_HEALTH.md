# Phase 37A — Codebase health audit

**Start with the Orders screen.** Its displayed amount can disagree with the
cashier's payment review. Keep server review authoritative. Fix the screen
before splitting large files or tuning queries.

For the subsequent fixes and measurements, see [Phase 37B–37E](PHASE37_ORDER_RELIABILITY.md).

This was a source audit with isolated examples. It changes no checkout logic,
data, schema, settings or devices. The issues below describe the pre-fix snapshot. No production
data was sampled and no payment was submitted. Frequency in operating shops
is unknown. The [Phase 35 hands-on checklist](PHASE35_MANUAL.md) remains open.

## 37B recommendation — Make the bill shown to staff reliable

The [Orders screen](../frontend_pos/src/features/admin/pages/OrdersPage.tsx)
groups date-filtered rows, calculates [display totals](../frontend_pos/src/features/admin/lib/orderDisplaySummary.ts)
and opens [payment review](../frontend_pos/src/features/admin/components/OrderGroupPaymentDialog.tsx)
using the first payable order. The [payment service](../backend_pos/src/services/payment.service.ts)
reloads every open, unpaid order in that group. Preserve that last check,
including stale payment protection and split balances.

| Priority | Reproduction and observed result | Required regression case |
| --- | --- | --- |
| High | Two open, unpaid dine-in rows with no table ID and table number 07 appeared together. The detail link used `?tableId=07`. The API requires a UUID and payment review selects only the anchor order. Missing numbers also share a fallback key. | Keep each legacy row separate, open by order ID and use the number only for display. Cover two missing numbers and two identical labels. |
| High | One table had 100 before midnight and 50 after midnight. Selecting the second day gave **50** under “Amount due”. The full open group totaled **150**. A delivery session can also span days. | Keep the date filter for history. Distinguish the day's subtotal from the complete outstanding balance, including prior split tenders. Cover both table and delivery groups, including a payment spanning days. |
| High | Start with one 50 order in the list and deliver its creation event. The handler prepended the same ID again. The card showed **100** for a single 50 order. | Merge by order ID. Test an event arriving after a list response, repeated events, an event during loading and an older event following a payment. Never reopen a paid order from stale data. |
| Medium | A failed fetch clears the list, sets `usingMock` and displays “Sample data” in both layouts. No sample rows are loaded. | Name the state for the failure. Show a retry action and distinguish it from a successful empty day. Test a slow previous request finishing after a date change. |

Evidence for the first three rows came from running the current TypeScript
helpers and event callback with fictional rows, in-memory state and stubbed
arithmetic for whole amounts. The fourth follows the error branch in source.
The [order validator](../backend_pos/src/validators/order.validator.ts) checks
table UUIDs. [Order detail](../frontend_pos/src/features/admin/pages/OrderDetailPage.tsx)
already supports a single order ID. The [schema](../backend_pos/prisma/schema.prisma)
allows a null table reference. No duplicate capture or database write was observed.

Keep these controls when extracting the grouping helper. Two rows with one
valid table ID or one delivery session each formed one group. Two counter
sales stayed separate. The API already handles a legacy delivery URL using
the order UUID. Keep [paid receipts](../frontend_pos/src/features/admin/lib/paymentReceipt.ts)
keyed by payment ID with the existing legacy fallback. Check a mixed food
and merchandise bill with tickets disabled as well as a retail sale with
tables disabled. Extend [payment tests](../frontend_pos/tests/atomicPayment.test.mjs)
and [workflow tests](../backend_pos/tests/api/workflowBoundaries.test.ts).

## 37C recommendation — Align day boundaries and protect order numbering

**High when devices or servers use different zones.** At 2026-01-01 17:30 UTC,
the [shop calendar](../backend_pos/src/utils/shopCalendar.ts) in Asia/Bangkok
returned January 2. A UTC register assigned the order to January 1, and the
[allocator](../backend_pos/src/services/orderNumber.service.ts) on a UTC server
used the prefix `ORD-20260101`. Selecting January 2 on that register starts
at 00:00 UTC, seven hours after the shop day began.

- Use the existing [ordering configuration](../frontend_pos/src/api/settingsApi.ts)
  time zone for initial selection, date changes and incoming events. Reuse
  [shop day bounds](../backend_pos/src/services/shopDayBounds.ts) for business-day
  queries. Preserve timestamp filters used by older clients. Compare identical
  timestamps across zones, midnight, year rollover and a daylight-saving change.
  Keep creation time and payment time distinct.
- **Medium, accounting labels.** A date-only January 2 value became January 2 at
  midnight UTC. On a Los Angeles server it remained inside the January 2
  [expense filter](../backend_pos/src/services/expense.service.ts), but
  [report formatting](../backend_pos/src/services/report.service.ts) emitted
  January 1. Test operator-entered dates separately from inventory purchase
  timestamps. Preserve historical accounting days when changing the formatter.
- **High impact, conditional on a numbering gap.** With a stub transaction
  containing suffixes 001 and 003, two calls returned 003 each time. The
  control with 001 and 002 correctly returned 003. The daily lock serializes
  callers, but counting rows cannot detect a gap. The [order service](../backend_pos/src/services/order.service.ts)
  retries a unique collision up to three times against potentially unchanged
  data. This demonstrates a failure condition, without establishing that
  normal sales create gaps. Check a gap, suffix 1000, simultaneous writers and
  a server/shop midnight crossing on an isolated product test database.
  Preserve existing numbers, uniqueness, advisory locking and idempotency.
  Plan the date-prefix transition together with allocation to avoid collisions.

## 37D recommendation — Tighten contracts and remove verified clutter

| Area | Evidence and action |
| --- | --- |
| Payment payloads | [Client payment functions](../frontend_pos/src/api/paymentApi.ts) type single-payment reads and confirmations as `Order` and group confirmation rows as `Order[]`. The server selects `PaymentInfo`, including nullable payment method and payment note, with no line items. The group response also returns a payment ID. Model that wire shape separately from the full review. Keep both single-order endpoints compatible even though no direct runtime callers of the two client wrappers were found. |
| API failures | The [error handler](../backend_pos/src/middleware/error.middleware.ts) can return validation messages, codes and details without data. [ApiResponse](../frontend_pos/src/types/api.ts) requires data. Keep separate success and failure types, retain [validation message handling](../frontend_pos/src/utils/errors.ts) and test stale checkout codes before centralizing response handling. |
| Shop terminology | The Android-only [selector](../frontend_pos/src/features/admin/components/RestaurantSwitchControl.tsx) says “Switch restaurant” even in a shop using retail terminology. Review visible copy and accessibility labels. Preserve the native plugin name, method names and printer identifiers. Keep [staff wording](../frontend_pos/src/features/admin/layout/staffWorkflow.ts) driven by saved operational settings, independent of branding. |
| Unused code | The extra backend compiler check reported nine unused declarations. Review the four menu helpers first. In inventory the unused variable holds the result of an expense write. Preserve that write. The relative import graph missed three files. Seed and admin tools use `config/database.ts`, and Vite uses `config/siteDocuments.ts`. Only [CollapsibleSection](../frontend_pos/src/shared/ui/CollapsibleSection.tsx) had no other reference in the searched product files. Check external consumers before deletion. |

Start typing order events and payment responses before broad compiler changes.
The existing product audit found no direct dependency removal candidates
under its tooling exclusions. Six web files contain six-digit hex colors.
Review their purpose before changing theme, print or hardware behavior.

## 37E recommendation — Split by responsibility and measure first

Ten runtime files exceed 1,000 lines. The largest are [printOrder](../frontend_pos/src/utils/printOrder.ts)
(2,249), the order service (1,608), MenuPage (1,590), ReportsPage (1,480)
and OrdersPage (1,404). Settings, Customizations, OrderDetail, Inventory
and the Android ticket builder also qualify. Size is a review signal.
Start with pure session grouping, date selection and event merging under
tests. Keep stock, cost snapshots and order insertion in one transaction.
Defer printer extraction until receipt and kitchen output can be compared
on supported devices.

Two performance questions remain unmeasured.

1. [listOrders](../frontend_pos/src/api/orderApi.ts) follows every cursor.
   [Tables](../frontend_pos/src/features/admin/pages/TablesPage.tsx) requests
   open unpaid orders in pages of 200. The Orders screen fetches the selected
   day before displaying 15 sessions per page. Measure requests, transferred
   bytes and render time with 201 and 1,001 fictional rows. A group straddling
   pages must stay complete. Avoid truncating a bill to its first page.
2. Order creation holds the shop lock while it creates lines and conditionally
   writes options, costs and stock changes. Compare query counts and lock
   waits for 1, 10 and 50 lines with competing registers. Inspect query plans
   against existing order indexes before adding indexes or changing locks.

## Repeatable checks and limits

From the product root with the project dependencies installed, run
`npm run audit:product` and `npm run audit:health`. Both are read-only.
The second uses the installed frontend TypeScript parser. It follows literal
relative imports from the API and web entry points, including type-only and
lazy imports. It excludes declarations, build scripts, tests and Android.
It cannot prove dead code or detect every computed import. The fictional
examples above were separate one-time probes. Promote them to regression
tests alongside the fixes.

| Check at audit time | Result |
| --- | --- |
| Product identity, currency, time zone literals and controller logging | Passed across 428 files |
| Explicit TypeScript `any` nodes | API 68 in 9 of 166 files, web 20 in 3 of 232. Kitchen reprints account for 18 and ReportsPage for 17. |
| Configured API and web type checks, frontend lint | Passed |
| `npm run test:frontend` | 310 passed, zero failed or skipped |
| Additional API `--noUnusedLocals --noUnusedParameters` | 9 diagnostics |
| Additional web `--noUncheckedIndexedAccess` | 211 diagnostics |

The last two checks are optional diagnostics outside the current compiler
settings. Reproduce with `node_modules/.bin/tsc --noEmit` in each package,
adding the indicated flags and `-p tsconfig.app.json` for the frontend.
Database concurrency, live transport, Android and physical printing were
outside this audit. Use only a dedicated product test database for integration
checks. Keep storefront work last, after workflow, performance, security and
release checks.
