# Phase 47 · Clean installation and release validation

**Manual sign-off pending.** The application under test came from a Git archive of
`515d3790dbaad907125c82f8a57f3c7d4e69ed10`. The new `test:install` command and its
two scripts ran against a second archive with just that test tooling added.
No shop data, credentials, uploads or dependencies were copied from the working
installation. Repeat the checks for the final revision before distribution.

## Verification record

**645 tests passed with zero failures or skips.** The Node 22 run covered
257 backend tests, 340 frontend tests, six handover tests and five local
hosting tests. The offline Android run added 37 unit tests. The demo debug
APK assembled successfully. Gradle warned about features deprecated before
Gradle 10. Installation, migration, restore and container drills are separate
from these counts.

The first archive still matched all 854 Git blobs after testing. The isolated
test database had zero users and orders before teardown. No deployment was
performed. The Git handover check will flag the Phase 47 changes until they
are included in a reviewed commit.

| Step | Local result |
| --- | --- |
| 47A · Source | The clean Git handover check passed before Phase 47 edits. The archive verified all 68 SQL files, the migration lock and schema. Both dependency installations used the committed lockfiles on Node 22.24.0 and npm 10.9.9. |
| 47B · Configuration | Fresh setup generated five private files. A second setup refused to overwrite them. The test checked separate secrets and database targets, browser settings and disabled Redis. Both dependency trees, Prisma generation, TypeScript builds, web build, lint and product audit passed. |
| 47C · First login | An isolated PostgreSQL 16 installation ran the real local migrations and admin command twice. All 68 applied checksums matched the manifest. One administrator remained and could sign in through the API. The shop had the default name and no active products, tables or orders. |
| 47D · Workflows | The signed-in admin saved Retail, Mixed, Counter café and Table restaurant in turn. Setup read back each revision, the applicable table and kitchen checks, cash-only tender and the disabled automatic receipt preference. The full suite also exercises service, retail returns and mixed sales in a shared shift. |
| 47E · Upgrade and recovery | Empty and synthetic legacy SQL replays passed. A restored order retained its exact cost, constraints and cascade. A separate disposable local demo restored its database, uploaded logo bytes, current and previous ordering preferences, and login together. The demo reset refused an active API and invalidated the old staff token after a permitted reset. |
| 47F · Handover | The release procedure and manual checks below replace the historical missing-source hold on `894419e`. The automated results apply only to the tested files and fictional data. |

## Recheck the release

1. **Verify the revision.** Use the authorized product checkout. Review the
   [source checklist](PHASE46_SOURCE_CHECKLIST.md), including licenses and
   exclusions. Record `git rev-parse HEAD`. Require a clean
   `npm run check:handover` and passing `npm run test:handover`. Extract
   `git archive HEAD` into an empty private directory. Run the remaining
   commands there. Do not copy ignored files or use the reference checkout.
2. **Verify the environment.** Use Node 22, npm and a local Docker Unix socket
   with the default builder. Confirm the `postgres:16-alpine` image is present.
   Start with a clean shell without database, payment, Compose, Docker builder
   or public endpoint overrides. The image build may need package downloads.
   The install test uses a temporary directory, a read-only fixture mount and
   a PostgreSQL data directory in memory. Its two containers share isolated
   loopback, publish no ports and need no existing development database.

   ```sh
   npm run check:migrations
   npm run test:install
   npm run setup:local
   npm ci --prefix backend_pos --ignore-scripts
   npm ci --prefix frontend_pos --ignore-scripts
   npm run prisma:generate --prefix backend_pos
   npm run build
   npm run lint
   npm run audit:product
   ```

3. **Run regressions.** Verify a free loopback port 55433 and the generated
   `pos_platform_test` target. Give this run a unique Compose project name
   and keep it in the same shell for the recovery check and teardown. If a
   port, project or target is already in use, leave it alone. Stop on failure
   and inspect the isolated run. Remove only test resources created by this run.

   ```sh
   export COMPOSE_PROJECT_NAME="pos-check-$(node -p 'crypto.randomUUID()')"
   docker compose --env-file .env.test.local -f compose.test.yml up -d --pull never --wait db
   npm run db:migrate:test
   npm test
   npm run test:recovery
   npm run test:hosting
   npm run test:hosting:containers
   ```

   The last test uses a separate random local project, simulated payments
   and fictional uploads. After recording results, confirm the project matches
   the one just created with `docker compose --env-file .env.test.local -f compose.test.yml ps`.
   After verifying the unique project and its temporary volume, use
   `docker compose --env-file .env.test.local -f compose.test.yml down --volumes`
   **only for that disposable test project**. Unset `COMPOSE_PROJECT_NAME`
   before using any other Compose workflow. For Android, use the
   [demo build instructions](DEMO_LOCAL.md#optional-android-demo) with a fresh
   demo configuration. A successful debug build does not verify physical output.
4. **Prepare the handover.** For an empty shop follow the [first-login guide](PHASE45_HANDOVER.md).
   For upgrades keep the existing accounts, migration history and shop settings.
   Record a consistent database and upload backup, the revision and the matching
   private configuration reference. Rehearse recovery on a separate isolated
   installation before an upgrade. Never reset or reseed an existing shop.
   Record the backup owner and the result without copying secrets into this file.

## Manual sign-off

Use only the [fictional demo](DEMO_LOCAL.md). Record the revision, date, tester,
browser or Android build, printer and width, expected and observed outcome for
each applicable case. Mark unavailable hardware or provider checks as untested.

- [ ] **Money and recovery.** Interrupt a drawer save, refresh and reconcile.
  On two registers perform a retail return and a split refund once each.
  Check stock, automatic versus manual payouts, a stale close and final totals
  against the [shift worksheet](PHASE43_BUSINESS_OPERATIONS.md#manual-checks-still-pending).
- [ ] **Android and printer.** Test background printing, a disconnected printer,
  retry and deliberate reprint. Verify one original receipt, no duplicate on
  refresh, a retail receipt with kitchen off and a mixed ticket for prepared
  items only. Use [cases 17–18](PHASE35_MANUAL.md#retail-stock-and-receipts).
- [ ] **Phone and desktop.** Verify two table QR destinations, admin and waiter
  navigation, confirmation dialogs and interrupted reads in each workflow.
  Follow [navigation](PHASE44_ADMIN_NAVIGATION.md#manual-acceptance-pending)
  and [shop setup](PHASE42_SHOP_SETUP.md#manual-checks).
- [ ] **Stripe Sandbox where enabled.** Check signed callbacks, declines,
  cancellation, expiry, retry and partial/full refunds. Check PromptPay only
  if offered. Follow the [sandbox cases](PHASE35_MANUAL.md#stripe-test-mode).
  Reconcile an uncertain result before attempting another payment.

Keep unresolved discrepancies visible. A passing automated run alone does
not authorize deployment or prove that a particular shop backup is recoverable.
