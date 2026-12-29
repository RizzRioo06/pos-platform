# Local development

For private temporary visitors, use `VISITOR_WORKSPACES.md`. Its dedicated cluster and launcher
are separate from the normal shop development/test setup below and the Phase 5 shared demo.

Use Node 22 (the CI runtime), npm, and Docker Desktop. Commands below run from the product
root. The ignored source checkout is a read-only reference.

## Setup

```sh
npm run setup:local
npm ci --prefix backend_pos --ignore-scripts
npm ci --prefix frontend_pos --ignore-scripts
npm run prisma:generate --prefix backend_pos
docker compose --env-file .env.local up -d --wait db
npm run db:migrate:local
npm run setup:admin:local
```

Setup refuses to overwrite existing files. It generates five ignored files with private
permissions and fresh passwords/secrets: `.env.local`, `.env.test.local`, `backend_pos/.env`,
`backend_pos/.env.test`, and `frontend_pos/.env.local`. Browser configuration contains URLs
and a deployment identifier; all credentials remain in backend/Compose files.

Development uses the `pos-platform-local` Compose project, its own PostgreSQL volume,
database `pos_local` on loopback port 55432, and `.local/uploads` for host-side uploads.
Redis caching is optional and disabled in this local preset. The Compose `cache` profile
can provide Redis on loopback port 56379. Use `REDIS_URL=redis://127.0.0.1:56379` for a host
API process, or `redis://redis:6379` for the container API. Set the chosen process's env file
explicitly before enabling caching. `REDIS_PORT` can choose a different host port.

## Run

In two terminals:

```sh
npm run dev:api
```

```sh
npm run dev:web
```

| Surface | URL |
| --- | --- |
| Public/customer site and QR destination | http://127.0.0.1:5173 |
| Admin portal | http://localhost:5173 |
| API health | http://127.0.0.1:4000/health |

`localhost` is the configured staff hostname; `127.0.0.1` keeps the public root available.
The Vite port is strict so it cannot silently choose a different QR destination.

The last setup step creates the first administrator only if no staff accounts exist.
Read `ADMIN_EMAIL` and `ADMIN_PASSWORD` privately from `backend_pos/.env` for the first
login at [the staff portal](http://localhost:5173/login). Repeating the initializer
leaves existing staff, passwords and roles unchanged. See [first administrator](PHASE45_HANDOVER.md#first-administrator-on-an-empty-local-installation)
for recovery guidance. Use the [separate demo](DEMO_LOCAL.md) for fictional data.

The administrator can now edit **Settings → Shop profile**: name/logo, public contacts,
tax and receipt-profile text, and guest Wi-Fi sharing. Ordinary public reads expose only
the intended public profile; complete settings require the admin endpoint. Guest Wi-Fi is
private by default and is used on customer information/table QR prints only after opt-in.
See `PHASE3_SHOP_PROFILE.md` for the API boundaries and remaining receipt/branding rollout.

## Automated checks

For a first-install rehearsal, run `npm run test:install` from a clean source
copy with Node 22, local Docker and the `postgres:16-alpine` image available.
It generates temporary private settings and runs the migration, first-admin
and workflow checks inside an isolated network. It does not need the development
or test database running. See the [release checklist](PHASE47_RELEASE.md).

For the full regression suite, verify the generated test settings and local
Docker context first. Use a separate Compose project and a free port 55433
when checking a new candidate alongside another installation.

```sh
docker compose -f compose.test.yml --env-file .env.test.local up -d --wait db
npm run db:migrate:test
npm run test:unit
npm test
npm run build
npm run audit:product
npm run test:recovery
```

Tests use a separate `pos-platform-test` project/volume and `pos_platform_test` database on
loopback port 55433. The root runner loads `.env.test`, forces test mode, disables Redis,
and checks the actual database host and name. API tests create and clean their own fixtures.
The root migration helpers additionally require the exact generated database and port.
Use `npm run test:api` for API tests and `npm run test:frontend` for browser-independent UI tests.

With port 4000 free and the backend built, `npm run smoke:local` starts its own temporary
API, checks health, a database read, CORS, QR restrictions, and Socket.IO authorization,
then stops that API. It requires the exact generated development target.

Manual browser end-to-end and physical printer checks are listed in `MANUAL_ACCEPTANCE.md`.
Full feature acceptance becomes useful after shop configuration and fictional fixtures exist.

## Dedicated local demo

Use [DEMO_LOCAL.md](DEMO_LOCAL.md) for the public demo accounts, reviewed catalogue and
fictional inventory/history. The demo has its own database on 55434, API on 4002, website
on 5175 and upload directory. It does not overwrite the development/test configuration.
Known public demo credentials are never defaults for normal shop seeding.

## Configuration boundaries

- Backend configuration is read from the backend process environment/`.env`. Errors identify
  variable names and requirements, without printing supplied values.
- Local/development URLs and database hosts must be loopback, private IPs, or the explicit
  Compose database/cache aliases. Production web origins require HTTPS. Template origins,
  credentials in web URLs, paths, wildcard CORS, and contradictory public/QR origins fail early.
- API, Socket.IO, and customer origins are explicit browser build configuration. Socket.IO
  may use its own origin. Catalogue calls go directly to configured APIs with credentials
  omitted; each API must allow its public website origin through CORS.
- The public catalogue defaults to one shop (`main`) at the configured API.
  `VITE_PUBLIC_SHOPS` optionally supplies a JSON array of `{id,label,apiUrl}` for separate
  shop deployments, with `VITE_PUBLIC_DEFAULT_SHOP` selecting the initial ID. Names, logos
  and contacts are read from each shop API. The old fixed-location environment keys are removed.
  Rebuild browser assets after changing catalogue deployment configuration.
- QR requests may specify only the configured public origin. Request Host headers and
  arbitrary query overrides cannot choose a destination.
- Upload writes, static reads, and deletion all use `UPLOAD_DIR`. Compose volumes are scoped
  by `DEPLOYMENT_ID`, with no globally fixed upload volume name.
- Dashboard/catalogue Redis keys include the deployment ID. Redis database 0 is supported;
  separate databases/deployments remain the business isolation boundary.
- Authentication storage is scoped by deployment ID. Native printer/visitor storage lifecycle
  isolation remains part of the later enrollment/workspace milestones.

Frontend `VITE_*` values are public and compiled at build time. They may be supplied through
build arguments or an appropriate local env file; redeploying configuration does not require
editing source. Docker contexts exclude all `.env*` files. Production examples deliberately
contain invalid placeholders and must be replaced with the new shop's infrastructure values.
Hosting, reverse-proxy rollout, and production deployment are not selected or performed here.

## Android

The temporary product application ID is `com.example.posplatform`, distinct from the client.
The Java namespace is retained until the Android identity milestone. Use independent signing.

After a fresh checkout/dependency install, prepare the generated native project:

```sh
npm run android:prepare --prefix frontend_pos
```

For a complete local Android check from the product root:

```sh
npm run check:android
```

This builds the web assets, runs Capacitor sync, then executes native unit tests and debug
APK assembly. `android:test` and `android:assemble` in the frontend package are also available
individually. The runner chooses the platform's Gradle wrapper, discovers Android Studio's
bundled Java runtime when `JAVA_HOME` is unset, and locates the standard local SDK. Explicit
`JAVA_HOME` and `ANDROID_HOME`/`ANDROID_SDK_ROOT` settings take precedence. Gradle's checked-in
daemon configuration selects its required Java toolchain.

The generated `capacitor-cordova-android-plugins` directory is required by Gradle and is
intentionally Git-ignored. Its absence prevents project import and can produce IDE markers
such as `unable to resolve class GradleException`. Run preparation first, then refresh the
Gradle project or reload the IDE window to discard the failed import. Workspace Gradle
discovery targets `frontend_pos/android`; the source reference and generated/cache folders
are excluded from the normal explorer/search view.

Use `git status --short --untracked-files=all` to distinguish actual untracked files from
ignored local dependencies, secrets, generated native files, and build output. Do not commit
those generated artifacts to fix editor markers.

- Omit `CAPACITOR_SERVER_URL` to use bundled web assets, already built with explicit endpoints.
- For remote-web mode, supply an HTTPS origin. Local HTTP additionally requires
  `CAPACITOR_SERVER_CLEARTEXT=true` and a local IP/hostname.
- Hosted selector builds (`-PproductionPos=true` or `-PlivePosTest=true`) require
  `-PposAdminUrl=https://...` and `-PposApiUrl=https://...`; optional second origins are
  `-PposSecondaryAdminUrl=...` and `-PposSecondaryApiUrl=...`. Missing/invalid targets fail
  at build configuration. Only configured target slots appear in the selector.
  Set `-PposShopLabel="Our shop"` and optionally `-PposSecondaryShopLabel="Second shop"`
  for the existing native selector. These select independent deployments, not database tenants.
- Existing local selector gateways use explicit `LOCAL_POS_BACKEND_URL` and the chosen private
  Mac IP. Before a LAN test, configure backend public/QR URLs and CORS to that exact gateway
  origin and configure the frontend to bind the intended private interface. Loopback QR codes
  cannot be scanned successfully from a different device.

The Java namespace is `com.example.posplatform`, matching the independent application ID.
Download folders, service actions, printer preferences and notifications use neutral product
identifiers. Client app preferences are not imported. Runtime profile enrollment, a final
product identity, and hardware verification remain later
work. A follow-up setup check on December 12, 2026 passed all 27 native unit tests and debug
APK assembly on this Mac. Inherited Gradle/plugin deprecation warnings remain; they do not
prevent the current build. Physical hardware and manual UI acceptance remain unverified.
