# Phase 45 · Installation and handover

## Choose the right starting point

| Purpose | Procedure |
| --- | --- |
| Empty local development installation | Follow [local setup](LOCAL_DEVELOPMENT.md#setup), including the first-admin step below. |
| Demonstration or training | Follow the [fictional demo setup](DEMO_LOCAL.md#first-setup-on-another-checkout). Use the separate demo database, accounts and device configuration. |
| Existing installation | Preserve the current credentials, database and uploads. Verify a matching backup and rehearse the [upgrade](PHASE35_READINESS.md#upgrade-an-existing-local-demo) on an isolated copy. Skip initialization, seed and reset commands. |

Each shop needs its own deployment, database, private configuration and upload storage. A branch ID or a different shop logo cannot separate business data.

## First administrator on an empty local installation

After generating the local configuration, installing dependencies, generating Prisma and applying the local migrations, run the following from the product root.

```sh
npm run setup:admin:local
```

The [initializer](../backend_pos/scripts/admin/initLocal.ts) checks the generated development files against each other. It accepts only the generated local database account for `pos_local` on loopback port 55432. The command reads the administrator email and password from `backend_pos/.env` and prints neither. It ignores shell database overrides. A transaction protects the first staff record against simultaneous runs.

- **Created** means the new administrator can sign in at [local staff login](http://localhost:5173/login) once both services are running. Read the generated credentials privately. Keep them out of tickets, screenshots and handover documents.
- **Staff accounts already exist** means the command left all accounts unchanged. Use the existing login. Repeating setup cannot reset a password, unlock an account or promote a waiter.
- **Could not confirm** means check the matching configuration files, local database and migrations before retrying. Preserve existing files. The separate password reset command can overwrite an account and has no role in first-time setup.

The [first-login tests](../backend_pos/tests/api/initialAdmin.test.ts) use the dedicated test database. They cover target mismatch, unchanged account state, two simultaneous attempts and sign-in through the existing authentication service.

## Operator handover

1. Record the candidate revision, shop type, time zone, currency, staff roles, device assignments and the person responsible for backups. Keep secrets in private storage.
2. Walk through [Settings → Shop setup](PHASE42_SHOP_SETUP.md#configure-a-shop) with the operator. Review prices, stock, opening hours, fees, supported tenders, kitchen and table behavior. Check existing QR destinations on a phone.
3. Demonstrate a sale, a rejected duplicate, a return and the end-of-shift count. Review [manual versus automatic cash refunds](PHASE15_CASH_SHIFTS.md#shift-workflow). Keep Stripe in test mode.
4. Record the browser, Android build, printer and paper size used for [manual acceptance](PHASE44_ADMIN_NAVIGATION.md#manual-acceptance-pending). Keep unresolved items visible. Check [release readiness](PHASE46_STABILIZATION.md) before preparing a distributable copy.
