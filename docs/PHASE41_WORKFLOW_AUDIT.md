# Phase 41 · Business workflows and package readiness

## Audit before changes

- Restaurant, café, retail and mixed suggestions already configure the default order type, table ordering, automatic preparation and the default for stocked products. Branding and payment preferences are separate. No new profile or database column is needed.
- A category archive removes its heading but leaves active products in public reads, new sales, additions and replacement SKU lookup. A saved schedule can still mark ordinary merchandise as a special. Apply the same visibility rule to new transactions. Keep historical orders, original returns and admin planning accessible.
- The waiter route allows catalog browsing but calls the administrator-only list. Categories, tables and customizations offer edits the server refuses. Retain permitted browsing and table tools. Enforce authorization on the server.
- Recovery checks exercise upgrades with synthetic legacy data. Verify an empty installation independently as well.

## Implemented rules

- **41B–C · Workflow configuration and dependencies.** The four [workflow suggestions](PHASE36_WORKFLOWS.md) keep the existing settings contract. Database tests save each suggestion and check the new sale, table association, preparation routing, stock, amount, hours, fees, receipt preference and staff payment choices.
- **41D · Catalog and financial consistency.** [Catalog visibility](../backend_pos/src/services/catalogAvailability.ts) requires an active product in an active category. A scheduled category also requires a matching shop weekday. This applies to the register, public lists and detail, new carts, later additions and replacement variants. Stock and availability checks still apply separately. Category and schedule changes take the same transaction lock as checkout. Changing a category to ordinary hides its old special assignments without deleting them.
- **41D · Existing sales.** Archiving a category leaves sold lines, unpaid balances and original return eligibility intact. An exchange must use a currently sellable replacement. The [retail tests](../backend_pos/tests/api/retailCatalog.test.ts) cover competing refunds, rejected exchanges, discounted partial returns and reconciliation. Admins can find hidden items in the catalog and move them to an active category.
- **41E · Staff access.** Waiters browse today's products in grid or list view and can still inspect categories, options, assignments, tables and QR tools. Administrators retain editing, archived inventory, recipe planning and future scheduling. Existing API authorization still applies.
- **41F · Install and upgrade.** The [local recovery check](../scripts/test-db-recovery.mjs) replays all SQL migrations in two separate disposable databases, then tests a dump and restore. A clean install requires a neutral shop with no users, orders, tables, categories or items. The upgrade exercises synthetic legacy settings, order history, table purposes and schedules. Use the [dedicated local test setup](LOCAL_DEVELOPMENT.md) before running `npm run test:recovery`.
- **41G · Additional finding.** A hidden daily product could still be selected as a modifier on a different dish. Public selections now omit the linked choice and its default while it is unavailable. A stale selection fails inside the sale transaction. The saved assignment reappears when eligible. If all choices in a required group are unavailable, supply an available choice or update the assignment before selling the dish. Required choices are never waived.

No dependency, migration, new environment variable, printer protocol or payment provider change is required. Refresh clients together with the API update. Old cached menu payloads use a different cache key. No live deployment was performed.

## Local verification

All 608 tests passed with no skips, comprising 245 backend, 326 frontend and 37 offline Android unit tests. Both TypeScript checks, web lint, the local demo web build, product audit and whitespace checks passed. All 68 migrations replayed on each install path and the isolated restore passed. The API suite ran without Redis. Hardware and interactive checks are separate.

## Manual checks still pending

Use fictional data in an isolated test shop. Keep the original preferences to restore afterward.

1. **Restaurant and café.** Open a table QR, add a scheduled dish and select a linked daily option on another dish. Remove today's assignment on a second register. Submit the stale cart and check for rejection without stock loss or a ticket. Refresh and verify that an ordinary option still works. Restore the assignment and verify the default returns. Try a café takeaway without a table.
2. **Retail.** Sell two discounted variants, pay with the test drawer, then archive their category. Check that a new sale and an exchange into that category are blocked. Refund one original unit and compare the receipt, stock and net sales. Move the replacement to an active category and retry the remaining eligible exchange.
3. **Staff roles.** As a waiter, search by barcode in both catalog views, inspect customization assignments and open a table QR. Check that no admin edit controls appear. As an admin, edit an item and schedule it for a future day.
4. **Mixed shop and hardware.** Sell a drink and a tracked product together. Verify one preparation ticket for the drink, both lines on the Android receipt and one stock deduction. Turn off automatic kitchen routing and confirm a manual receipt still prints with no kitchen ticket.
5. **Disposable upgrade rehearsal.** Compare shop preferences, open bills, earlier receipts and inventory before and after an upgrade using a fictional pre-upgrade database. Check the same records after restoring the backup. Never use a client database for these checks.
