# Phase 34 · Reliability and recovery checks

## Inventory

Changes to a single ingredient now wait for earlier changes to finish
before reading its balance and batches. This covers consumption, restock,
waste, unit edits, archiving and corrections to linked restock expenses.
Independent ingredients can still be updated at the same time.

Switching between supported weight or volume units scales batch and usage
quantities and inversely scales their unit prices. Total value stays the
same. For example, 10 kg costing ฿100 becomes 10,000 g at ฿0.01 per gram.
The minimum-stock alert remains a manual setting. Enter the threshold in
the new unit before saving. The fix applies to new conversions. Review batches converted on earlier
versions against original receipts. The original unit cannot always be
inferred safely, so no automatic historical correction runs.

## Request privacy

Protected responses, including authentication failures, request private
storage with no caching. API access logs use the method, route pattern or
an unmatched label, response status and timing. They omit request values
such as query strings and identifiers. The production error handler avoids
logging raw exceptions. Review any separate proxy or host logging independently.

## Repeatable local checks

Use the dedicated product test database only. Verify the local Docker
context and the test configuration for `pos_platform_test` before testing.
The database must be running and migrated through the [workflow migration](PHASE33_WORKFLOWS.md).

- `npm run test:backend` includes stock concurrency and conversion checks,
  authentication and log privacy, sales history, reversals and refunds.
  The multi-line case records timings for a 24-line order and four concurrent
  report reads and checks the results agree. These are local measurements.
- `npm run test:frontend` checks report presentation and CSV data.
  `npm run test:hosting` exercises the local gateway and operator checks.
- `npm run test:recovery` requires the local `postgres:16-alpine` image.
  It first replays the migrations in an isolated container, adding fictional
  legacy records just before the workflow migration to check defaults,
  QR purpose and category scheduling. A separate restore drill copies
  only the dedicated test schema to a disposable container with
  networking disabled and no host mounts. It inserts a fictional order and
  cost, dumps that database, then restores into a second empty database
  in one transaction. It verifies the exact decimal, source relationship,
  single-source constraint and cascading deletion. Docker removes the
  container on exit. The drill creates no retained backup.

This checks local database recovery only. It does not verify a deployment's
backup schedule, uploaded images, credentials or recovery time. It also
does not measure peak shop capacity or certify a hosted system's security.
For the device and receipt checks see [Phase 32](PHASE32_COST_HISTORY.md).
