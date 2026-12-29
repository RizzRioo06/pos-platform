# POS Platform · New chat handoff after Phase 48

## First message for the next assistant

I'm continuing my existing POS Platform project. Read this handoff and the repository's [AGENTS.md](../AGENTS.md). Start with a read-only check of my checkout, compare it with the checkpoint below and read the [onboarding guide](PHASE48_ONBOARDING.md) and [acceptance notes](MANUAL_ACCEPTANCE.md). Summarize where we stand, flag any differences and explain what you recommend next and why. I will do the manual tests later. Wait for me to agree on the next phase before implementing it. No deployment, production access, commits or pushes for this orientation.

## Find the correct project

- Open the product root containing [AGENTS.md](../AGENTS.md), `backend_pos/` and `frontend_pos/`. Leave the ignored reference checkout alone.
- The only authorized repository is [RizzRioo06/pos-platform](https://github.com/RizzRioo06/pos-platform).
- Use [`feat/kitchen-service-screen`](https://github.com/RizzRioo06/pos-platform/tree/feat/kitchen-service-screen). The branch name predates the broader POS work. Do not assume the default branch contains this checkpoint.
- The [Phase 48 application checkpoint](https://github.com/RizzRioo06/pos-platform/commit/0d3ebef0f1971cc35448aed2a31bf18e0f354270) is `0d3ebef0f1971cc35448aed2a31bf18e0f354270`. All 16 files were pushed together. The remote hash was verified and the working tree was clean. This handoff was added in a later documentation commit. No deployment was initiated.
- This file contains context only. A new account needs access to the checkout or repository separately. If unavailable, say which details remain unverified. Never ask for secrets in chat.

Run these read-only checks from the product root when available.

```sh
git status --short --branch
git rev-parse HEAD
git log -3 --oneline
git show --stat --oneline 0d3ebef
```

If the checkout has advanced, review the newer work first. If it differs, preserve local edits and report what changed. Do not reset, clean, force-push or switch branches to make it match. After reviewing the project scripts, the source-only checks are `npm run check:handover` and `npm run test:handover`. Pending source edits can legitimately make the first check fail.

## Product direction and working style

The goal is a reusable, sellable POS package for independent shops. Preserve the proven restaurant experience while supporting cafés, retail such as shoes or watches, and mixed businesses. Make day-to-day admin screens simple. Keep all authorized tools accessible, including less common ones.

- Work phase by phase. Explain new phases first. Once approved, proceed independently, reproduce findings, fix confirmed problems and add regression coverage. Report actual results and outstanding manual cases separately. Prefer concise updates.
- Keep the shared React, Express, Prisma/PostgreSQL and Android architecture. Audit existing settings before adding configuration. Avoid client-specific defaults, hardcoded labels that drive logic, unnecessary dependencies and broad rewrites.
- Shop deployments, databases, credentials and upload storage are separate. Switching a workflow does not create or isolate a shop. Keep product identity, shop settings, environment configuration and fictional demo data separate.
- New storefronts come last. Agency management, subscriptions, package restrictions and a multi-tenant rewrite are deferred. Preserve features and permissions. No Phase 49 scope was agreed at this checkpoint.
- Use project coding and test tools. The owner handles UI and physical-device checks later. Do not access client domains, servers, databases, deployed APIs or live POS systems. No deployment. Previous commit and push permissions were specific to completed work.
- Never include credentials, local databases, backups, uploads or real customer data in handoffs. Verify targets before app, migration, seed, test or cleanup commands. Use only a dedicated product test database for database-backed tests. Preserve applied migration names and bytes, licenses, fonts and hardware identifiers.

## Behavior to preserve

| Workflow suggestion | Register starts with | Tables | Automatic kitchen | New item default |
| --- | --- | --- | --- | --- |
| Table restaurant | Dine-in | On | On | Prepared |
| Counter café | Takeaway | Off | On | Prepared |
| Retail | Counter sale | Off | Off | Stocked |
| Mixed café and retail | Takeaway | On | On | Prepared |

Suggestions change those four choices. Shops retain hours, fees, payment methods and receipt preferences. Full replacement presets are a separate explicit action. Existing products, bills, stock, cost snapshots and queued work must survive a switch. One previous ordering revision can be previewed and restored. Restoration does not reverse transactions.

A merchandise return depends on the sold line being non-prepared, tracked and identified by SKU at sale time. Turning off kitchen routing does not reclassify it. Kitchen tickets, printed receipts, payment status and fulfillment are separate concerns. The existing Waiter role can confirm payments. Preserve admin-only controls.

Payment workflows belong to each shop. Keep Stripe Hosted Checkout in Sandbox only, with THB, server-calculated totals, verified webhooks and duplicate protection. Stripe can settle the remaining balance of one eligible order. Multi-order table bills stay cashier-managed. Group Stripe settlement is deferred. See [`PAYMENT_BACKLOG.md`](PAYMENT_BACKLOG.md).

## What was completed

- **Phases 33–43** covered reusable business workflows, operational reliability, inventory and payment consistency, setup and cross-industry verification. Earlier commercial features and testing history are indexed in [`README.md`](../README.md).
- **Phases 44–46** covered admin navigation, operator handover, source packaging and migration safeguards. The earlier missing-migration issue was resolved. Keep the checks in place.
- **Phase 47** verified installation, first login, workflow switching and recovery in isolated environments. See [`PHASE47_RELEASE.md`](PHASE47_RELEASE.md) and commit `85a9683`.
- **Phase 48A–G** audited and reused four suggestions, added first-use and retail return guidance, surfaced unfinished work after disabling shortcuts, separated printer loading from setup, guarded stale kitchen confirmations and documented onboarding. No new migration or dependency.

For implementation details start with [`shopSetup.service.ts`](../backend_pos/src/services/shopSetup.service.ts), [`orderingDefaults.service.ts`](../backend_pos/src/services/orderingDefaults.service.ts), [`shopSetup.ts`](../frontend_pos/src/features/admin/lib/shopSetup.ts) and [`KitchenModeCard.tsx`](../frontend_pos/src/features/kitchen/KitchenModeCard.tsx). The admin-only setup summary includes unfinished dine-in orders, kitchen tickets and unresolved kitchen prints when their corresponding shortcuts are off.

## Verification and remaining work

The Phase 48 isolated run passed **653 tests** with no skips (259 backend, 346 frontend, 37 Android, six handover and five local hosting). Builds, lint, product audit and disposable installation passed. Gradle warned about future Gradle 10 compatibility. The strengthened restoration test passed on rerun. The temporary test environment was removed. After the commit, the handover check matched all 68 migrations and six handover tests passed. These are historical results for this checkpoint. New changes need appropriate fresh checks.

**Manual acceptance is still pending.** No go-live approval. Use fictional data and dedicated test equipment. Record revision, browser or device, expected and actual results and any reproduction steps.

| Pending check | Where to start in the repo |
| --- | --- |
| Desktop and phone onboarding, staff access, four profiles and switching with open work | [`PHASE48_ONBOARDING.md`](PHASE48_ONBOARDING.md) |
| Two registers, stale edits, drawer recovery, split refunds, stock and returns | [`PHASE43_BUSINESS_OPERATIONS.md`](PHASE43_BUSINESS_OPERATIONS.md) |
| Table QR destinations, navigation, Android background printing, disconnected printer and duplicate receipt prevention | [`PHASE47_RELEASE.md`](PHASE47_RELEASE.md) |
| Stripe Sandbox callbacks, declines, cancellation, expiry, retries, refunds and PromptPay if available | [`PHASE35_MANUAL.md`](PHASE35_MANUAL.md) |
| Full checklist and results to record | [`MANUAL_ACCEPTANCE.md`](MANUAL_ACCEPTANCE.md) |

For setup consult [`PHASE45_HANDOVER.md`](PHASE45_HANDOVER.md), [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md) and [`DEMO_LOCAL.md`](DEMO_LOCAL.md). Verify the actual local environment first. Never assume a new checkout has the previous account's configuration.

## Suggested next conversation

Explain the most important remaining readiness risks. If the owner has results, triage those first. Otherwise identify any genuinely untested software behavior that can be checked locally and propose a bounded next step. Avoid inventing another phase solely to keep numbering going.
