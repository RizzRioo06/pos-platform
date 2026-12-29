# Phase 10 · POS package maintenance

This pass covers the existing React, Express, Prisma and native Android product.
There are no new shop settings, roles, migrations, demo resets or package restrictions.
The web report export now calls an additional admin endpoint. Update the API first.

## What changed

| Area | Result |
| --- | --- |
| Inventory, recipes and expenses | Shared field parsing accepts form numbers and numeric strings. Blank fields, booleans, arrays and invalid IDs fail before writes. Existing ingredient field aliases remain supported. |
| API errors | Express handles rejected controller promises through the existing error middleware. This also applies hosted-demo log redaction. Successful response shapes are unchanged. The web client displays field validation detail when the server returns a generic validation message. |
| Calendar | Dashboard and reporting queries share date validation. Local calendar inputs keep their day. ISO timestamps with offsets are converted to the configured shop day. Invalid calendar dates return HTTP 400. |
| Staff use and ingredients | Event queries use inclusive shop midnight and exclusive next midnight. PostgreSQL resolves both boundaries independently. The date of a FIFO withdrawal comes from its inventory transaction. |
| Report export | The admin endpoint `GET /api/v1/reports/ingredient-usage?start=YYYY-MM-DD&end=YYYY-MM-DD` aggregates by ingredient ID. It returns name, unit, quantity, weighted average cost and total cost. The browser no longer downloads every usage row. The existing batch history endpoint remains available. |
| Web presentation | One module owns the THB code, symbol and screen, tender and PDF amount formats. Settlement is still THB. Bilingual report tables and PDF rendering are separate from the React page. Failed PDF capture removes its temporary DOM. |
| Dependencies | Removed three unused direct dependencies from the frontend manifest and lockfile. These were the Radix label and radio group packages and class-variance-authority. Capacitor CLI and Android registration remain required. |

**Accounting conventions.** The daily usage chart counts units used. The PDF continues
to include all FIFO withdrawals, including waste. Manual expense dates are entered
accounting days. Existing records also include timed restocks. Their legacy date filters
remain separate from the shop event clock. Review expense date storage and the browser's
default date picker against the shop timezone before expanding financial reporting.

## Audit and follow-up work

Run `npm run audit:product` from the repository root. It reads runtime source only.
It flags known client identity strings, misplaced THB or timezone literals and controller
logging that bypasses the shared handler. The older bridge-name check and two printer
character-handling expressions are compatibility exceptions. No new import exceptions
were needed. Keep the existing [import checks](PHASE1_IMPORT.md) for provenance,
licenses, migration integrity and excluded artifacts.

The file size, color and import counts are review prompts. The scan uses text matching
and cannot establish that every line or dependency is used. It excludes generated web
bundles, demo data, tests and the reference checkout.

| Finding from the first pass | Next action |
| --- | --- |
| Ten runtime files exceed 1,000 lines. The largest are the web print utility, catalog editor and order service. | Extract catalog forms and order display logic behind behavior tests. Keep the order lock and transaction boundaries intact. Defer printer restructuring until receipt and kitchen output can be compared on hardware. |
| Six web source files contain six-digit hex colors. | During branding work, review chart and navigation colors against theme tokens. Keep print CSS, QR contrast and PDF text legible on white paper. |
| Product identity, shop data, deployment settings and demo fixtures already have separate owners. | Keep software identity in `config/product.ts`, shop overrides in `ShopSettings`, timezone in deployment configuration and sample catalogs in `prisma/demo`. Use catalog terminology in customer-facing text. Preserve existing menu API names for compatibility. |
| The test schema has no date index for inventory transactions or expenses. The purchase-line unique index starts with the purchase order ID. | Measure date-range and outstanding-order queries with representative synthetic volumes before adding indexes. Existing sales, movement and receipt indexes remain unchanged. |
| The PDF export still has multiple layout paths and the UI uses browser-local date defaults. | Compare daily and period exports in both languages. Check a device in a different timezone. Keep these cases in the reporting milestone. |

## Verification

- Run `npm run audit:product`, `npm run lint`, `npm run build`, `npm run test:frontend`
  and `python3 scripts/check-import.py`. Run `npm run test:backend` only against the
  dedicated local product test database.
- The API tests cover the instants immediately before, at and after shop midnight,
  a later FIFO record creation time, malformed writes and report permissions.
  The frontend tests cover amount formats, demo labeling, escaped table content,
  failed capture cleanup and error messages.

### Manual checks for the combined test session

1. In the local demo, record ingredient use and staff use. Select that shop date and
   compare the staff list with Reports. Export daily and period PDFs in English and
   Myanmar. Check quantities, costs, demo labels and text rendering.
2. Check a fractional price at checkout and on the receipt. Confirm a waiter cannot
   open the admin reports. Try an invalid expense date and confirm nothing is saved.
3. On a hardware-enabled Android test build, print a mixed sale and a kitchen reprint.
   Check the currency, Myanmar text and totals. Only prepared items belong on the
   kitchen ticket. Continue with the [catalog and stock checklist](PHASE9D_CATALOG.md#local-acceptance-checks).
