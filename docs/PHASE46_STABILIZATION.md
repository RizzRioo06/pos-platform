# Phase 46 · Local verification and release hold

This historical record covers the working tree based on `894419e` and Node 26.12.1.
Commit `515d379` resolved the missing-source issue. See [Phase 47](PHASE47_RELEASE.md)
for the Node 22 installation results and remaining manual checks.

## Verification record

| Check | Observed result |
| --- | --- |
| Backend | 257 passed, zero skipped on the isolated loopback test database with Redis disabled. Includes the combined shift, first login and account preservation. |
| Frontend | 340 passed, zero skipped. Includes route visibility for both roles, mobile navigation, reminder failures, dashboard recovery and refund controls. |
| Android | 37 unit tests passed, zero skipped in offline demo mode. Gradle reported deprecated features ahead of Gradle 10. |
| Build and static checks | Frontend and backend TypeScript checks, initializer type check, demo web build, frontend lint, product audit and whitespace check passed. |
| Clean and upgrade | All 68 SQL migrations replayed in disposable offline PostgreSQL databases. A clean shop had no staff, products, orders or tables. Synthetic legacy settings and workflow rules survived the upgrade. |
| Recovery | The isolated dump and restore preserved a fictional order, exact cost and relational constraints. The test staff count returned to zero and the test database was stopped afterward. |

The database checks used only test targets. The new local administrator command was checked against settings generated in memory. Its transaction and login were exercised on the dedicated test shop. The command was never run against a development or live shop.

## Before packaging at the Phase 46 checkpoint

Use the [17-migration checklist and companion file inventory](PHASE46_SOURCE_CHECKLIST.md)
for this working tree. The local checksum check passed and all six packaging tests passed.
The Git handover check correctly blocked `894419e` at that point.

1. **Review the source revision.** At verification, 17 of the 68 migration files in the working tree were missing from the current commit. Other runtime, test and handover files were also untracked. A Git archive of that commit would omit them. Review the required product files and include them in a candidate revision without changing applied migration bytes. Exclude private configuration, uploads, backups, generated binaries and the reference checkout. Preserve notices and license files.
2. **Verify the exact candidate.** From a clean copy, repeat the [installation and first login](PHASE45_HANDOVER.md) and [isolated checks](LOCAL_DEVELOPMENT.md#automated-checks). Confirm the complete migration list, operational settings and login. Preserve a matching backup and prove that it restores in isolation. The synthetic restore covers database behavior only.
3. **Record manual results.** Complete [navigation and recovery](PHASE44_ADMIN_NAVIGATION.md#manual-acceptance-pending), the [shift checklist](PHASE43_BUSINESS_OPERATIONS.md#manual-checks-still-pending) and applicable [device and Stripe test cases](PHASE35_MANUAL.md). Physical output, Android background behavior, real two-register timing and provider callbacks remain unverified in this pass.

The following read-only checks help compare the candidate with the working tree. Review pending changes individually before selecting the handover files.

```sh
git status --short -- backend_pos frontend_pos scripts docs package.json README.md
git ls-files --others --exclude-standard -- backend_pos/prisma/migrations
git ls-tree -r --name-only HEAD -- backend_pos/prisma/migrations
git diff --check
```

Do not clear an installation, replay an uncertain payment or send another print just to make a check pass. Record the original outcome, reconcile it, and repeat the affected case with fresh fictional records.
