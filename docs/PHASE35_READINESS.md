# Phase 35 · Local release candidate and handover

This candidate uses the existing web app, API, PostgreSQL database and
optional Android print worker. Use one deployment, database, upload directory
and set of secrets per shop. Verify the target before any write. Shop names,
branch IDs and cache keys cannot separate two businesses.

## Prepare a clean copy

1. Include the application source, lockfiles, Prisma migration history,
   build scripts, license and font notices. Exclude private environment files,
   keys, local uploads, backups, client artwork, debug builds and demo logins
   from a shop installation. Keep all generated configuration private.
2. Use Node 22 and the [local installation guide](LOCAL_DEVELOPMENT.md) for
   an empty development shop. For fictional staff, products and stock, use
   [first-time demo setup](DEMO_LOCAL.md#first-setup-on-another-checkout)
   in its dedicated environment. Seed only a new, empty demo.
3. Set the shop identity, deployment time zone, opening hours and QR destination.
   Verify THB pricing and settlement.
   Review [ordering defaults and preset effects](PHASE33_WORKFLOWS.md) with the
   operator. Confirm prices, packaging, delivery fees, payment methods and
   receipt preferences before the first sale. Stripe stays test-only.

## Upgrade an existing local demo

1. Finish active payments and check outstanding prints. Record the current
   version and settings. Preserve a matched backup of database, uploads and
   configuration and verify it can be restored in isolation. Stop the demo
   API, website and print worker. Leave the database running.
2. Verify the local Docker context and the demo configuration target
   `pos_platform_demo` on `127.0.0.1:55434`. Stop if any target differs.
   From the product root run `npm run prisma:generate --prefix backend_pos`
   and `npm run demo:migrate`. Confirm both
   [workflow preferences](../backend_pos/prisma/migrations/20261229000200_workflow_preferences/migration.sql)
   and [ordering suggestions](../backend_pos/prisma/migrations/20261229000300_ordering_suggestions/migration.sql)
   have been applied.
   Never reset or reseed an existing database to apply an upgrade.
3. Start `npm run demo:api`, then `npm run demo:web` in another terminal.
   Refresh old tabs and update the demo Android app before resuming printing.
   Check existing table codes, the legacy Delivery destination, scheduled
   categories and outstanding bills. Leave the preset unchanged for existing
   restaurants unless an operator chooses to change the saved settings.

## Verify the candidate

Run the [isolated test setup](LOCAL_DEVELOPMENT.md#automated-checks) with
`pos_platform_test` on loopback port 55433. Keep the demo and test databases
separate. From the repository root run the following checks.

```sh
npm run test:backend
npm run test:frontend
npm run test:hosting
npm run test:hosting:containers
npm run test:recovery
npm run lint
npm run build
npm run audit:product
python3 scripts/check-import.py
npm run demo:android
```

The [migration and restore drill](PHASE34_RELIABILITY.md) verifies fictional
records in disposable databases. Automated payment tests simulate Stripe.
The container check builds a fresh, randomly named local test installation.
It tests access, local HTTPS, QR generation, staff login, sockets and simulated
payments. It saves an uploaded image and counter settings, backs up both
volumes, resets only the disposable installation and checks the restored
preferences and exact image bytes. Allow Docker space for local build images.
The backend build context excludes local uploads, backups and archived photos.

The [debug APK](DEMO_LOCAL.md#optional-android-demo) targets the local demo
and requires the USB forwarding described there. Keep it out of shop builds.

## Hands-on acceptance

Run `npm run demo:check` against the running loopback demo before starting.
Use the [numbered manual tests](PHASE35_MANUAL.md) to record the remaining
browser, Stripe test mode and physical printer results.

Use fictional items and a test printer. Save the original settings first.
Record the version, browser, device, printer model, result and any discrepancy.

| Scenario | Expected result |
| --- | --- |
| With table service, scan table A, add a dish and a stocked item, then review A and B. | Only A has the bill, both lines are charged once and only the dish reaches the kitchen. |
| With counter service, scan an ordinary watch SKU under Specials and settle with printing off. | No table dependency, kitchen alert or paper. One paid receipt in history and one stock decrement. |
| Sell one shoe size and return it to stock as an admin. | Only that size changes. Verify the refund and net sales. A waiter cannot issue the return. |
| On Android, leave background printing on with automatic kitchen tickets off. Request the watch receipt once. | One receipt with the correct amount and tender, no new payment or kitchen job. Check the queue before retrying after a disconnect. |

Restore the settings and verify the original QR again. Use the
[manual acceptance list](MANUAL_ACCEPTANCE.md) for broader device and
provider checks. Multi-order bills still require cashier settlement.

**Hold the release** if migration, reconciliation, destination or device
checks fail. Pause writes and workers, retain the failure record and reconcile
any new transactions before recovery. Rehearse recovery with the previous
application and matching backup in isolation. Never discard later sales or
replay payment and print requests blindly. A passing local build still needs
the hands-on checks above and a separate review of the intended installation.
