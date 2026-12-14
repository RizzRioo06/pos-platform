# Phase 1 import report

## Scope

Import the source application into the independent product repository with fresh history,
without starting it, contacting client services, or changing the reference checkout.
The manifest accounts for all 534 tracked source files: 416 unchanged copies,
27 sanitized files, and 91 exclusions. Feature logic, tests, dependency
lockfiles, native printer integrations, and all 46 SQL migrations are retained.

## Exclusions

- Client uploads, screenshots, raster artwork, and the seeded-account credential reference.
- Source server configurations, operational runbooks, incident investigations, captured
  production responses, and portfolio/setup documents. Product instructions replace them.
- An ad hoc database inspection script that logs user and order records.

No source `.git` directory, Git objects, remote references, local environment files,
database dump, or signing keys are imported. Runtime uploads start empty.

## Import-specific changes

- Replace former production URL literals, nginx host patterns, public contact/location
  links, and build-time origins with `example.invalid` placeholders and fictional contacts.
  These are placeholders, not the final configurable deployment model.
- Replace the same client contacts/map references in inherited UI tests with fictional
  fixtures. Existing contact interactions, location switching, and API assertions are retained.
- Replace production featured-item UUIDs with deterministic fictional UUIDs. Selection
  logic remains; dedicated demo fixtures and configurable selections come later.
- Replace client artwork references with new SVG assets and Android vector resources.
- Require explicit admin/waiter seed credentials and remove fixed account defaults.
  Keep login fields empty and use a neutral email hint. Demo orders/expenses now
  require explicit opt-in.
- Rename root package, Docker image/artifact, CI database, and fixed upload-volume names
  where needed to separate the product from the source deployment.
- Exclude the reference checkout, private environment variants, signing files, and runtime
  uploads through tracked ignore rules. Retain source licenses and font notices.

Every modified source file is listed as `sanitized` in the manifest; all other retained
source files are byte-identical. Compare retained files against the recorded source commit
to inspect the import changes. The manifest is an initial import record, not a constraint
that future product changes remain identical to the source.

## Remaining Phase 2 and later work

This import is not a claim that the app is neutral, tenant-safe, or release-ready.

- Replace remaining shop labels, Java/app identity, storage prefixes, fixed location lists,
  metadata, and policy text through the planned configuration work.
- Replace `.invalid` endpoints with validated local configuration and explicit production
  settings. Configure API, Socket.IO, public/customer/QR origins, and uploads consistently.
- Extend existing shop settings for logo, receipt profile, and supported operating preferences.
  Current hours and currency assumptions remain; public settings responses need deliberate scoping.
- Separate production bootstrap from guarded, fictional demo seeding. The inherited seed
  still updates seeded accounts and is not safe for an established shop database.
- Implement full visitor-workspace reset/expiry/cleanup and isolation of auth, uploads,
  caches, sockets, storage, and print queues. Existing operational cleanup is not a demo reset.
- Configure generic Android enrollment and independent signing. Native Bluetooth protocol
  UUIDs remain unchanged because they identify compatible hardware, not customer records.
- Evaluate hosting after measuring the isolated workspace footprint; no provider is selected.

## Verification

Completed locally on December 12, 2026:

| Check | Result |
| --- | --- |
| File accounting and SHA-256 comparison | 534/534 source files accounted for |
| Migrations and license | All 46 SQL migrations and `LICENSE` unchanged |
| Frontend `npm test` | 141 passed, 0 failed, including TypeScript checking |
| Frontend `npm run build` | Passed |
| Prisma client generation and backend `npm run build` | Passed |
| Backend `npm run test:unit` | 30 passed, 0 failed |
| Missing seed credentials | Seed rejected before any database operation |
| Retained credential/client-literal checks | Passed; values withheld |
| XML/vector parsing and static asset references | Passed |
| Source reference checkout | Original commit and clean working tree retained |

The full-addition `git diff --cached --check` reports 199 inherited whitespace warnings
across nine files (197 trailing-space lines and two blank EOF lines). Comparison against
the source confirms that none occurs on an import-modified line. They are retained to
preserve source bytes and keep this import focused; this is not a clean formatting baseline.

Dependency installation used the retained lockfiles with lifecycle scripts disabled.
Prisma client generation was a separate step and did not connect to a database. Unit
tests used an ephemeral JWT secret, empty Redis configuration, and a deliberately unusable
loopback database URL; database operations in these tests are mocked. No database was
started, seeded, cleaned, restored, or queried. No application server was started.

Checks ran with the available Node 26.12.1/npm 11.20.0. Existing CI targets Node 22; that
CI runtime has not been exercised locally. Installation reports an inherited Multer 1.x
deprecation/security warning. Dependency security review is pending; no dependency versions
or application architecture were changed during import.

The checker prints paths/categories without secret values and scans reachable product
history as well as proposed files. It also derives source credentials/contact/item literals
from the ignored reference checkout to detect accidental reuse without republishing them.
Heuristic scanning is supplementary to dedicated offline secret scanning before any
publication decision; no credentials are validated against services.

UI acceptance, database transaction tests, Android builds, and physical-printer verification
remain unverified until their dedicated local environments are prepared.
