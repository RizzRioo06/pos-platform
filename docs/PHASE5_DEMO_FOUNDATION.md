# Phase 5: dedicated local demo

## Delivered

The product has an isolated, reproducible local demo. All existing feature access remains
available. This milestone does not create a hosted service or private visitor tenancy.

- `compose.demo.yml` and `scripts/demo-config.mjs` create a separate loopback PostgreSQL
  database/role/volume, generated private infrastructure credentials, API/website configuration
  and upload directory. Setup refuses overwrites. Normal development/test targets are separate.
- `backend_pos/src/demo/target.ts` validates exact local demo targets before commands/runtime.
  Demo mode refuses production/remote targets; normal mode refuses reserved demo configuration.
  Frontend configuration similarly requires matching demo identity and origins.
- `backend_pos/prisma/demo/` contains the curated catalogue, eight reviewed unbranded photos,
  public admin/waiter accounts and synthetic operational fixtures. It includes categories,
  modifiers/defaults/linked menu options, add-ons, daily specials, tables, menu stock,
  ingredients/recipes/FIFO batches, restocks/use/waste, expenses, staff consumption and
  historical/open orders across dine-in, takeaway and delivery. No source operational IDs,
  customer records, credentials, branded photos or private export are tracked.
- One additive migration creates `DemoState`, a singleton ownership/generation marker.
  It is not a tenant schema. All 46 inherited migrations and the license remain untouched.
- The dedicated seed preserves edits on repeat runs. Confirmed reset requires matching
  database/upload ownership and refuses a running demo API using a PostgreSQL advisory lock.
  Reset restores fixtures and uploads, removes old jobs and generates fresh record IDs/JWT
  generations. Initial seed refuses a populated unowned database.
- `src/demo/runtime.ts` verifies database/upload generations before serving and returns a
  no-store public runtime description. Public credentials are exposed only in demo mode.
  Normal shop seeds continue requiring explicit credentials.
- `frontend_pos/src/demo/RuntimeGuard.tsx` checks API/website mode agreement, displays the
  persistent demo notice, handles unavailable demo APIs and detects reset generations.
  Product-owned storage is cleared on the dedicated demo origin; unrelated keys remain.
  A fresh generation defaults to browser preview with auto-print disabled.
- Demo payment confirmation retains the existing atomic cash/PromptPay workflow with a
  server-owned simulation note. Receipt snapshots, kitchen tickets, unpaid slips, table/delivery
  QR labels and exported PDF pages carry demo markers. Existing printing transports remain.
  Demo public ordering works outside normal shop hours; normal shop scheduling is preserved.
- Android has an independent debug demo application ID, label, preferences and download folder.
  `scripts/demo-android.mjs` saves its APK separately. It loads the local demo via optional USB
  port forwarding. No APK was installed and no printer/device was accessed.

## Data boundaries and recovery

The supplied catalogue had no ingredients/recipes. All 15 ingredient definitions, 51 recipe
lines, costs, stock, prices, expenses and 31 orders are synthetic. Eight JPEGs passed visual
branding review and selected embedded metadata marker checks; three branded PNGs were excluded.
Seven menus use neutral placeholders. See the asset provenance file for the archive digest.
Demo JPEGs explicitly use binary Git attributes so the inherited Prisma line-ending rule
cannot transform their bytes. Staged contents are checked against the reviewed files.

The private raw archive remains Git-ignored. Public demo passwords are intentionally confined
to the dedicated credential module; the heuristic source-literal scanner has an exact-file,
two-field, digest-validated exception for those approved values. Secret-pattern and reachable
history checks remain enabled. This is not a comprehensive independent secret audit.

Uploads use staging/backups with restoration on caught transaction failures. Matching generation
markers prevent serving mismatched database/filesystem state. Database and filesystem changes
are not a cross-resource transaction: a power/process failure can leave owned recovery artifacts.
Review those before recovery/reset; see `DEMO_LOCAL.md`. Reset is an operator CLI action, with
no public reset endpoint. Stop Android background printing before reset and sign in again.

## Verification

Local verification on December 12, 2026:

| Check | Result |
| --- | --- |
| Backend regression suite | 92 passed, no failures/skips |
| Frontend type checking and regression suite | 170 passed, no failures/skips |
| Dedicated demo integration | 12 scenarios passed |
| Demo Android debug assembly/unit tests | Passed; 32 native tests |
| Normal Android debug assembly/unit tests | Passed; 32 native tests, no failures/skips |
| Backend/frontend builds | Passed |
| Normal local API/privacy/CORS/QR/Socket.IO smoke check | Passed; runtime exposes no demo accounts |
| Reset allowlist against current schema | All 25 application tables covered; migrations excluded |
| Import/proposed files/reachable history heuristic scan | Passed, values redacted |
| Whitespace, original migrations/license/reference checkout | Passed/preserved |

Automated coverage includes target guards, fixture consistency, role access, simulation labels,
every direct print transport, PDF page markers, mode mismatch behavior, storage boundaries,
runtime locking and generation invalidation. Integration tests also force a fixture insertion
failure and verify database rollback plus upload restoration. Reset assertions include exactly
six fresh tables, catching and correcting an omitted table in the initial reset allowlist.
Final normal Android checks restore the normal generated Capacitor configuration; the separate
demo APK is retained under ignored local artifacts. Inherited Gradle deprecation warnings remain.

Browser UI, phone scanning and physical printer results remain pending for the user's manual
acceptance in `MANUAL_ACCEPTANCE.md`. No installation, push or deployment was performed.

## Next milestone: private visitor lifecycle

1. Define a workspace allocator and admission/rate limits outside shop APIs. Default to a
   separate database/role, upload root, secrets and deployment per active visitor workspace.
   Share immutable application images and reviewed fixture assets; do not infer isolation from
   shop IDs, browser keys or the singleton marker.
2. Allocate workspace URLs with trusted routing and ownership tokens. Enforce expiry in HTTP,
   Socket.IO and print-job access, then stop processes and delete only owned databases/files.
3. Add owner-scoped browser reset using the same lifecycle/ownership checks, invalidate old
   sessions, recover failed provisioning/reset operations and test simultaneous visitors.
4. Establish idle/hard expiry, cleanup retries, resource limits, abuse controls and capacity
   checks before public access. Default proposal: 30-minute idle, two-hour hard expiry and
   10-minute cleanup retries, subject to provider capacity and the user's approval.
5. Select hosting/database services using current free-tier limits, suspension behavior,
   storage persistence and automated provisioning support. Research providers when chosen;
   this phase does not assert a suitable free provider or deploy to one.

Decisions needed before that milestone: intended concurrent visitors, hosting budget/region,
expiry durations, workspace access model and a final commercial Android application ID.
Keep billing/packages out of scope. Existing theme styling is unchanged; a visual redesign
can be a separate requested milestone. No push, deployment or client infrastructure change
is part of Phase 5.
