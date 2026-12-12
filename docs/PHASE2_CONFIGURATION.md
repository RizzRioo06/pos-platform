# Phase 2 configuration report

## Delivered

- Validated backend deployment configuration, including database targets, secrets, CORS,
  public/QR origins, numeric limits, timezone, proxy hops, cache namespace, and upload root.
- Validated frontend configuration shared by browser startup and Vite build evaluation.
  API, Socket.IO, public URLs, and optional catalogue targets have no hosted defaults.
- Direct public catalogue/settings calls that omit staff credentials; removed legacy Vite
  and nginx upstream proxies. Public metadata, robots, and sitemap use the configured site
  origin. Local indexing is disabled.
- QR URL resolution restricted to the configured public origin, independent of Host headers.
- A generated local preset with separate development/test databases, secrets, volumes,
  ports, and upload directories. No application code or database migrations are customer-specific.
- Safe local migration/test/smoke helpers, deployment-scoped auth tokens and cache keys,
  and consistent upload serving, writing, and deletion.
- Android targets supplied by build configuration rather than fixed hosts, plus an independent
  temporary product application ID. Native web-print base URLs come from frontend configuration.
- CI/build recipes receive explicit local fixture URLs; Docker contexts exclude env files.

The original import manifest is preserved. `check-import.py` verifies its frozen import
commit and scans current product files/history separately, so later implementation changes
do not rewrite provenance.

## Verification

Completed on December 12, 2026 using newly created local product databases:

| Check | Result |
| --- | --- |
| Development and test Compose definitions | Validated |
| Fresh database migrations | All 46 applied successfully to each database |
| Backend unit/validation/printing tests | 37 passed, 0 failed, 0 skipped |
| Database-backed API/concurrency/reprint/table-order tests | 43 passed, 0 failed, 0 skipped |
| Frontend TypeScript and automated UI/configuration tests | 146 passed, 0 failed, 0 skipped |
| Backend and frontend builds | Passed |
| Actual frontend build with missing API configuration | Rejected before bundling |
| Actual backend startup with missing JWT secret | Rejected before listening |
| Setup rerun and file permissions | Refuses overwrites; five config files remain unchanged, ignored, mode 0600 |
| Local API/Socket.IO smoke | Passed; its temporary API process stopped |
| Built site metadata/robots/sitemap | Configured origin; local noindex |
| Source snapshot/current-file/history heuristic checks | Passed; matched values withheld |
| Migration/license integrity and source checkout | Preserved |
| Git whitespace check | Passed for this milestone's diff |

The inherited API fixtures required two portability corrections: print jobs now use the
configured branch, and table/reprint database guards accept neutral local test database
names. All eight previously skipped table-order cases now execute. One case simulates a
future Node clock; its first inserted row is explicitly timestamped to that same day before
the next allocation because PostgreSQL's clock is not mocked. Product ordering/numbering
logic was not changed to accommodate the test.

Development/test PostgreSQL services remain running in their separate local Compose
projects. API and frontend application servers are not left running. No client repository
changes, client connections, production deployment, push, billing, feature restrictions,
or production seed were performed.

## Remaining work

Shop branding, logo/receipt settings, configurable operating hours/currency, complete public
location content, and guest/private settings response boundaries are later milestones.
The broad inherited seed still requires a dedicated replacement. Visitor workspace lifecycle
and comprehensive native profile isolation are not established by these configuration changes.

Existing dependency audit/deprecation findings, full Node 22 CI execution, Docker image builds,
Android hardware, UI end-to-end testing, and a dedicated offline secret scanner remain
separate verification tasks. Local checks use the available Node 26.12.1 runtime.

## Android setup follow-up

The post-milestone IDE review reproduced a failed Gradle project import caused by the
missing generated `capacitor-cordova-android-plugins` directory. Capacitor sync restored it.
The product Gradle build and all 27 native tests then passed, including debug APK assembly.

The inherited Android npm commands used `gradlew.bat` unconditionally. They now prepare the
native project and use a platform-aware wrapper runner with local JDK/SDK discovery. The
root `npm run check:android` command was verified end to end on this Mac. Workspace Gradle
discovery and explicit DSL imports support editor reimport without disabling diagnostics.
No generated Android artifacts or local secrets are added to version control. Windows/Linux
runner paths have not been executed here; physical hardware verification is still separate.
