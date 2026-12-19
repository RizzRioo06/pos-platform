# Kitchen service screen — demo milestone

Implemented on `feat/kitchen-service-screen`, starting from `9d7d52c` (the current container-security fix branch). This is an additive product change. Nothing is pushed or deployed; the reference checkout and client infrastructure are untouched.

## Try the local demo

Follow `DEMO_LOCAL.md` for the dedicated configuration and database. With that target verified:

```sh
npm run prisma:generate --prefix backend_pos
npm run demo:migrate
npm run demo:api
# In another terminal:
npm run demo:web
```

Sign in at `http://localhost:5175/login` with the public demo credentials displayed there. Open **Settings → Kitchen workflow**, choose **Switch to kitchen screen**, and confirm. Open **Kitchen** in another tab at `http://localhost:5175/admin/kitchen`. Use **New Order** or the customer website to place fictional orders.

The software default remains **Printed tickets**. The local trial can enable **Interactive screen** through the same administrator-only API used by Settings. Existing shop preferences and records survive the migration. Each shop still needs its own deployment/database.

## Service behavior

- **Printed tickets:** existing automatic kitchen jobs, Android workers, reviewed reprints, receipts and payment behavior remain available.
- **Interactive screen:** new kitchen items create durable tickets instead of automatic paper jobs. Authenticated administrators and waiters can use the board. Preparation is separate from order fulfilment, payment and stock: **New → Preparing → Ready → Handed over** never pays or closes an order.
- New tickets contain quantities, three-language names, modifiers, add-ons, line notes and order instructions. Structured contact, delivery-address, pricing and payment fields are excluded from the board. Free-text notes remain visible as entered.
- Extra items create separate tickets; already prepared lines are not replayed. Manual charges appear only if explicitly marked for the kitchen. Historical orders are not automatically backfilled.
- Cancellation updates the affected ticket in the same database transaction. Cancelled lines are crossed out, a prominent alert remains until acknowledged, and stale actions fail. Partial cancellation preserves remaining work. This does not change existing stock/refund policies.
- Backward preparation actions and recall from recent handovers record the authenticated actor and time. The board shows the latest eight events per ticket and 30 completed tickets; the database retains the full event history. Active tickets are not truncated.
- Socket signals refresh the board, with five-second polling for recovery. Controls pause on fetch failure or stale data; successful refresh is required before acting again. Updates use the ticket revision, so simultaneous screens cannot silently overwrite each other. Nothing is queued for offline execution.
- Sound requires tapping **Sound on** on each device. It signals new tickets and cancellation changes, subject to browser audio restrictions. Fullscreen keeps the demo label visible; item-language selection falls back to English for missing translations.
- Staff see a ready-ticket banner on other admin pages. The existing order-detail/reviewed reprint flow remains the deliberate paper fallback; its review covers the selected order's active kitchen items, rather than automatically selecting only one screen ticket. No automatic printer fallback occurs.

## Switching workflows

Review the outstanding counts in Settings. A change of mode is serialized with order routing and both printer-dispatch APIs.

- **Paper → screen:** explicit confirmation transfers only pending, unattempted automatic kitchen jobs. Those original jobs are cancelled atomically with creating tickets for their source item IDs. Printed tickets are not replayed. Jobs accepted by a printer, attempted/failed jobs, and explicit reprints block switching until the operator resolves them; they may already exist on paper.
- **Screen → paper:** finish all active tickets and acknowledge cancellations first. Completed history remains available. Future items use the printer queue.
- Receipts and deliberate reviewed kitchen reprints remain dispatchable in screen mode. Automatic kitchen jobs are also excluded defensively from printer claim/list/recovery results in that mode.

Stop Android/background printers before a trial mode change and inspect pending work. A physical printer cannot be recalled after it has accepted bytes.

## Storage and import review

One new migration adds `ShopSettings.kitchenMode`/revision and separate kitchen ticket, source-item and event tables. Existing migration filenames and bytes are unchanged. Source item IDs are unique across screen tickets; snapshots keep the original kitchen instructions even when menu labels later change. Settings stay database-backed, rather than deployment variables or browser-only preferences.

The demo reset table allowlist explicitly includes the three new tables. Reset removes kitchen history alongside fictional orders, and existing demo generation/authentication boundaries still apply. No new import is performed; these are milestone additions, with no customer artwork, identity, license/font notice, Android identifier, or printer protocol change.

## Automated checks

```sh
npm run db:migrate:test   # dedicated verified test target only
npm run test:kitchen
npm test
npm run build
npm run lint
npm run test:hosting
python3 scripts/check-import.py
git diff --check
```

Kitchen API coverage includes authentication and permissions, transfer confirmation, refusal of unsafe mode switches, all three order types, snapshots, duplicate order retries, simultaneous ticket updates, progress/recall, added items/manual charges, cancellation acknowledgement, printer/receipt routing, and a mode-switch/print-claim race. UI tests exercise displayed notes/customizations, single submission, stale/offline controls, cancellation alerts, paper mode and failed-action refresh.

## Manual acceptance

1. Open staff Orders and Kitchen in separate tabs. In screen mode place dine-in, takeaway and delivery orders. Check quantities, modifiers, notes, waiting age, English/Myanmar/Thai fallback and no automatic paper jobs.
2. Progress a ticket through preparation, ready and handover. Check the staff ready banner, recent history/recall, and unchanged bill/payment. Add an extra item and verify only the addition becomes new work.
3. Cancel one line while another remains, then cancel the order. Confirm crossed-out items, acknowledgement, two-screen refresh and refusal of stale actions.
4. Disconnect/reconnect the kitchen device. Confirm the warning, paused actions, server refresh and no repeated orders. Reload during preparation and verify progress survives. Try sound/fullscreen and narrow/tablet layouts.
5. Complete active work, switch back to paper and submit an order. On an explicitly selected nonproduction Android/printer, check one physical kitchen ticket. In screen mode check no automatic ticket; separately confirm a reviewed reprint and payment receipt still work.
6. Check a guarded demo reset only when intentionally ready to discard fictional edits: stop API/web/Android first, use the documented confirmation, then verify kitchen history is empty and mode returns to the printed-ticket default.

Physical hardware, a newly packaged Android release, and public hosting acceptance remain manual. This branch does not implement kitchen-only accounts, stations, partial per-item preparation stages, service refunds, ingredient consumption rules, or changes to bill closure.

## Validation recorded on December 19, 2026

- Full regression run: **106 backend tests** and **188 frontend tests** passed (including the initial 10 API/six UI kitchen cases).
- Final focused run after additional edge coverage: **12 kitchen API tests** and **seven kitchen UI/reconnect tests** passed. This adds partial-cancellation and paid-before-preparation coverage, plus late-response/reconnect recovery.
- Backend/frontend builds, frontend lint, five hosting gateway/operator tests, import/provenance checks and `git diff --check` passed. A read-only Prisma comparison of the migrated dedicated test database against the schema reported **no difference**.
- The additive migration was applied only to verified local `pos_platform_test:55433` and `pos_platform_demo:55434` targets. The normal development database was not migrated. The local demo's one unattempted pending paper job was transferred, and two explicitly fictional trial orders were added to show Preparing/Ready. Existing demo data was not reset.
- Browser automation was unavailable in this session, so no live-browser visual acceptance is claimed. The board was exercised through component tests and local REST checks. Physical printer/Android tests and guarded reset acceptance remain manual.

When changing branches locally, regenerate the Prisma client for the selected branch. The migration is additive; do not delete or rewrite an applied migration to switch back.

## Phone testing follow-up

`npm run demo:lan` starts both demo processes on the computer's selected private Wi-Fi/LAN address; `-- --host=<private-ip>` selects explicitly. See `DEMO_LOCAL.md`. Existing localhost defaults/configuration files and fictional records are preserved. The LAN opt-in keeps the database loopback-only and rejects public addresses, wildcard binds, mixed origins and visitor/hosted configurations. Validation: 45 backend unit tests, 21 frontend configuration/demo tests, build and lint passed; local LAN HTTP/CORS/login/board and authenticated Socket.IO checks passed. Connectivity from the physical phone remains a manual check.

## LAN blank-screen repair

Safari reported `504 Outdated Optimize Dep` for React Hook Form, Capacitor, clsx and Tailwind Merge, followed by a failed lazy route import. The same stale URLs reproduced locally. The LAN dev server now uses a cache separate from localhost, scans lazy screens/utilities up front, explicitly prebundles those dependencies, and forces optimization on LAN startup. A React error boundary offers a manual reload after render/lazy-load failures instead of an empty root; it does not clear browser or shop data and never replays an order.

Verification: the actual served development-module graphs rendered both login and the authenticated kitchen board in local DOM startup diagnostics. The new rejected-lazy-import test verifies visible recovery and retained browser data. Shared UI tests, frontend build/lint and diff/import checks pass. Safari/phone visual confirmation requires reloading the existing stale page once.

## Managed-hosting preparation

The shared hosted-demo flag now enables staff login and authenticated kitchen routes on the same hostname as the customer homepage. This corrects an existing frontend routing blocker; normal public-only deployments retain their original route restrictions. Focused route tests cover the customer root, login, unauthenticated kitchen redirect, administrator/waiter kitchen access and normal public-host behavior; typecheck/lint pass.

Render deployment is a separate adapter from the existing Compose target. Its database identity, uploads, gateway protection, health checks and maintenance workflow must be adapted and validated before deployment. No managed-hosting resources have been created. The paused, uncommitted sound experiment is excluded from the release preparation.
