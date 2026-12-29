# Phase 48 · Shop onboarding and workflow changes

Use a separate installation and database for each shop. A workflow changes the
current shop. It does not create a new shop or isolate another customer's data.
Use the [installation guide](PHASE45_HANDOVER.md) for first login and the
[local demo](DEMO_LOCAL.md) for practice with fictional records.

## First setup

1. Sign in as an administrator. Open **Dashboard → Check shop setup** or
   **Settings → Shop setup**. Set the shop name and check the receipt details
   in **Shop profile**. Branding can be changed independently.
2. Before adding products, open **Ordering**. A new installation starts with
   table service. Choose a suggestion, adjust the draft and read **Review
   changes**. The four columns below are the only fields a suggestion changes.

| Suggestion | Staff order | Tables | Automatic tickets | New item |
| --- | --- | --- | --- | --- |
| Table restaurant | Dine-in | On | On | Prepared |
| Counter café | Takeaway | Off | On | Prepared |
| Retail, including shoes and watches | Counter sale | Off | Off | Stocked |
| Mixed café and retail | Takeaway | On | On | Prepared |

3. Check the shop time zone, opening hours, delivery and box fees, register
   payment methods and receipt preference. Suggestions keep these choices.
   Check fees inherited from earlier service, especially for packaged items.
   Keep at least one register method enabled. Choosing Cash or PromptPay does
   not configure Stripe. Keep provider tests in the sandbox. Use **Save
   defaults**. The separate **Replace all ordering defaults** option also
   replaces payment, fee, hour and receipt settings.
4. Create a category and a test item. For merchandise in a mixed shop, select
   **Use product settings**. Give each variant a SKU and verify its stock.
   Merchandise returns require a non-prepared line with tracking and a SKU at
   sale time. Turning off tickets leaves existing prepared items classified
   as prepared. Check the **Prepared items** note for available items today
   when the new item default is stocked and automatic tickets are off. Review
   other scheduled or unavailable products before selling them.
5. For table service, check the exact table reached by each QR code. For
   preparation, choose the kitchen screen or printed tickets. Receipts are
   independent. **Accounts** creates staff with the existing Waiter role,
   which includes confirming payments. Use individual logins.
6. Return to **Shop setup → Check again**. Follow the first action and review
   the notes even when all configuration checks pass. Confirm a test sale on
   the intended register, including its receipt and stock movement.

## Changing an existing shop

Before changing defaults, review open bills and unfinished kitchen work with
the operator. After saving, open **Shop setup**. **Review existing work** takes
priority over ordinary setup actions without changing the configuration score.

| When a shortcut is off | What to check |
| --- | --- |
| Table ordering | **Review table orders** opens unpaid, open dine-in orders from all shop days, including orders without an assigned table. The count is orders, so several can belong to one bill. Confirm the balance before collecting. |
| Automatic tickets | **Review tickets** opens the kitchen screen. Finish active tickets and acknowledge outstanding cancellations. |
| Automatic tickets | **Review print queue** opens the kitchen workflow summary. Reconcile unresolved kitchen jobs with the physical printer before retrying. Receipt jobs are excluded. Changing the destination alone leaves automatic tickets off. |

Refresh after resolving the work. If another admin saved settings first,
reload and review the current values before editing. A failed kitchen refresh
requires a retry and a fresh switch request. When device status is unknown,
check Android before restarting printing. Other Settings sections stay usable
while printer information loads.

For an unintended save, discard any unsaved edits, open **Ordering → Preview
previous settings**, review and save. One earlier ordering revision is
available after a changed save. This does not reverse sales, payments, stock
movements or print jobs. Check the separate kitchen destination independently.

## Implementation and verification

- **48A–B.** The [workflow guide](PHASE36_WORKFLOWS.md) and
  [existing workflow definitions](../backend_pos/src/config/shopDefaults.ts)
  support all four profiles and custom choices. The saved fields determine
  the matching suggestion. Shop preferences, brand, deployment settings and
  demo fixtures stay separate. No new schema, preset store or permission.
- **48C–D.** First-use guidance covers the unchanged table defaults on an empty
  catalog. The [setup summary](../backend_pos/src/services/shopSetup.service.ts)
  adds `handoff` to admin-only `GET /api/v1/settings/setup`. Each count is zero
  while its shortcut is enabled. The [checklist](../frontend_pos/src/features/admin/lib/shopSetup.ts)
  accepts older responses without these counts. Use the updated API and UI
  together to see the reminders. The setup read never sends jobs or changes sales.
- **48E–F.** [Setup tests](../backend_pos/tests/api/shopSetup.test.ts) check
  counts and exclusions. [Workflow tests](../backend_pos/tests/api/workflowBoundaries.test.ts)
  compare a bill, stock, costs, table and queued work across a retail change,
  a rejected stale edit and restoration. [Settings tests](../frontend_pos/tests/showcaseSettings.test.mjs)
  and [kitchen tests](../frontend_pos/tests/kitchen.test.mjs) cover guidance,
  permissions, delayed devices and failed or stale confirmations.
- **48G.** Use this guide with the [release checklist](PHASE47_RELEASE.md).
  A passing setup score alone cannot verify payments, hardware or staff access.

Local verification used an isolated copy of `85a9683` with the Phase 48 code
and tests, Node 22 and a dedicated PostgreSQL 16 test database. All 653 tests
passed with no skips (259 backend, 346 frontend, 37 Android, six handover and
five local hosting). The workflow suite passed again after strengthening the
previous-revision check. Lint, builds, product audit and the disposable first
install passed. Repeated initialization kept one admin and matched all 68
migration checksums. The demo debug APK built with a Gradle 10 deprecation
warning. Run the Git handover check on the eventual clean commit.

## Manual checks pending

Use isolated test installations only. Record the revision, device, starting
settings and result. Restore the test settings after each scenario.

1. **First login.** On desktop and mobile, choose Retail before the first item.
   Confirm tracking starts on and preparation off. Change to Counter café and
   check the next item starts prepared. Verify the first item is unchanged.
   Sign in as staff and check that admin settings stay inaccessible.
2. **Two registers.** Place an unpaid test table order with a kitchen ticket.
   Switch to Retail on register A. Attempt an older edit on B and confirm a
   reload is required. Follow the existing work links, verify the same bill
   and ticket, then preview and restore the previous settings. Verify the
   original stock deduction and ticket appear only once.
3. **Android and printer.** With a test printer unavailable, verify setup
   and account editing remain usable. Restore the connection, check the
   printer before retrying and confirm a mixed sale prints only the prepared
   line in the kitchen and both lines on the receipt. Interrupt a kitchen
   mode refresh. Retry must leave the confirmation closed.
4. **Closing and payment.** Follow the [two-register shift checks](PHASE43_BUSINESS_OPERATIONS.md#manual-checks-still-pending)
   and [release sign-off](PHASE47_RELEASE.md#manual-sign-off) for refunds,
   returns, drawer recovery, provider testing and hardware acceptance.
