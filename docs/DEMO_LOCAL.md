# Local demo

The demo uses separate local infrastructure and fictional operational data. It is not a
hosted visitor service or a multi-business database. Anyone using this local demo shares
its current database until the operator resets it. Private visitor workspaces come later.

## Start the prepared demo

For an older checkout, follow the [upgrade checklist](PHASE35_READINESS.md#upgrade-an-existing-local-demo)
before starting the updated services. Existing shops keep their saved settings.

This workspace already has its demo configuration, database, migrations and seed. Start
these in two terminals from the product root:

```sh
npm run demo:api
```

```sh
npm run demo:web
```

- Staff login: `http://localhost:5175/login`
- Customer homepage/menu: `http://127.0.0.1:5175/`
- Customer ordering: `http://127.0.0.1:5175/waiter`
- API: `http://127.0.0.1:4002`

The login page displays the intentionally public admin and waiter credentials. The admin
email is `admin@pos.com`; the waiter email is `waiter@pos.com`. These are only demo identities,
and no email is sent. Normal shop seed commands continue requiring explicit credentials.

## First setup on another checkout

Install the existing backend/frontend dependencies using the normal local guide, generate
Prisma, and start Docker Desktop. Then:

```sh
npm run demo:setup
npm run demo:db
npm run demo:migrate
npm run demo:seed
```

Setup refuses to overwrite any of the three demo configuration files. Infrastructure secrets
are generated, stored with private permissions and ignored by Git; public account credentials
are kept separately in the demo module. The database command waits for PostgreSQL readiness.

| Resource | Dedicated demo target |
| --- | --- |
| Compose project | `pos-platform-demo` |
| Database / role | `pos_platform_demo` / `pos_demo` |
| PostgreSQL listener | `127.0.0.1:55434` |
| Volume | `pos-platform-demo_demo_data` |
| Uploads | `.local/demo-uploads/` |
| Backend configuration | `backend_pos/.env.demo` |
| Browser configuration | `frontend_pos/.env.demo.local` |

The demo mode accepts only these dedicated loopback targets and development mode. The
reserved demo database/deployment cannot run as a normal shop with demo mode switched off.
Redis is disabled for this local demo. Hosted use needs the next infrastructure milestone.

## Data and behavior

For a fresh workspace, optionally choose `npm run demo:seed -- --catalog=retail`,
`--catalog=shop` or `--catalog=cafe` instead of the default seed. In an existing demo,
open **Admin → Settings → Branding → Demo catalogs** to add items without a reset.
See [catalog and inventory checks](PHASE9D_CATALOG.md).

Fresh retail and shop demos use the counter preset. The café uses table service.
Importing sample items into an existing demo leaves its ordering preferences alone.

The default full restaurant fixture includes five categories, 15 menus, seven add-ons, six modifier groups,
18 modifier options, 15 ingredients, 51 recipe lines and six tables. All 15 dishes use fictional names
and original illustrations. Existing seeded workspaces keep their original data.

Prices, menu stock, inventory units/costs, recipes, expenses and 31 historical/open orders are
fictional. A required rice-portion group demonstrates a default choice and a linked-menu option.

FIFO fixtures contain restocks, usage, waste and balanced batches; chili paste demonstrates
low stock. Ingredient FIFO and menu-item stock remain separate existing application features.
These illustrative recipes are not claims about the source restaurant's production recipes.

Seeded tables are manually open, and demo public ordering remains available outside normal
shop hours. Production scheduling behavior is unchanged. Editing settings, menus, inventory,
accounts and all other existing features remains available. Reset restores public logins if
account edits make them unusable.

Cash and PromptPay use the existing manual confirmation workflow. In demo mode, the server
pins a simulation note to confirmations and print snapshots, and the browser explicitly labels
the actions. No real payment provider is introduced. Receipts, unpaid slips, kitchen tickets,
table QR labels and exported report pages identify demo data. The report filename is prefixed
with `DEMO_`. Changing editable receipt text cannot remove the server-owned demo print flag.

The browser defaults to manual print previews on a new demo generation. Existing compatible
Bluetooth/USB/network/intermediary-app paths remain available when explicitly configured.
Bitmap shop logos remain supported in browser receipts and QR sheets, not raw thermal receipts.

## Seed and reset

`npm run demo:seed` is idempotent: after initial setup, it preserves current demo edits. Initial
seed refuses a nonempty database without the expected ownership marker, apart from the neutral
bootstrap profile inserted by migrations. Reset needs both database and upload ownership markers.

Stop the demo API, website and any Android background print service before reset. Then run:

```sh
npm run demo:reset -- --confirm=pos_platform_demo
```

The API holds a shared database advisory lock throughout its runtime; reset requires an exclusive
lock and refuses while the API is active. The reset transaction clears only the explicitly listed
application tables in the dedicated demo database, restores fixtures, replaces the owned upload
tree and creates a new generation with fresh record IDs. Migrations remain applied.

JWTs carry that demo generation. Old logins, cart/table/menu references and queued print jobs are
invalid after reset; the browser notices a changed generation and clears only its product-owned
storage on this demo origin. The native app must be stopped and signed in again. Private visitor
lifecycle enforcement and automated expiry are not implemented here.

Uploads are staged with a recoverable backup and restored after caught transaction failures.
The database and upload markers include matching generations; API startup refuses mismatches.
A process/power failure can leave a `.local/demo-uploads.backup-*` or `.demo-seed-stage-*` recovery
directory. Review ownership and recover/clean those local demo artifacts before resuming. This
is not a cross-resource transaction or a replacement for backups.

## Automated checks

To check the **running** local demo without resetting it, run `npm run demo:check`.
It reads the database and upload ownership markers, migration list, outstanding
checkout and receipt counts, API runtime, customer menu and web entry pages.
It makes no Stripe calls and sends no print jobs. See the
[Phase 35 checklist](PHASE35_MANUAL.md) before testing devices.

Only use the following reset-based suite on an expendable demo.

```sh
npm run build
npm test
npm run test:demo
```

`test:demo` intentionally resets this disposable demo and runs temporary loopback API processes.
It refuses an already running demo API. It covers fixture/FIFO balances, marker guards, repeat
seed, login roles, payment/print labels, live reset locking, stale JWTs/sockets and upload cleanup.
It stops its API and leaves clean fixtures ready. Browser/hardware acceptance is manual.

## Phone or tablet on the same Wi-Fi

Run the API and website together using the explicit LAN launcher instead of the two localhost commands:

```sh
npm run demo:lan
# If more than one network address is available, select your computer's Wi-Fi IP:
npm run demo:lan -- --host=192.168.1.119
```

The launcher prints the current phone login/kitchen links. Use that address on both the computer and phone while LAN mode is running. Both devices must be on the same Wi-Fi/LAN with device-to-device access. Sign in again on the IP-based origin; its browser session is separate from localhost.

This opt-in binds only the selected assigned private IPv4 interface (website 5175, API/socket 4002). Browser API/socket URLs, CORS, staff hostname and table QR origins agree. The PostgreSQL database remains on loopback 55434 with the same ownership and upload guards. No configuration files are rewritten, no data is reset, and normal localhost startup remains the default. Stop with Ctrl-C before returning to the two localhost commands. No router forwarding or public deployment is required.

## Optional Android demo

```sh
npm run demo:android
```

This builds and tests an independent debug app, `com.example.posplatform.demo`, named
`POS Platform Demo`. Its APK is saved at `.local/demo-artifacts/pos-platform-demo-debug.apk`;
no installation occurs. App preferences and the `Downloads/POSPlatformDemo` folder are separate
from the normal product. The normal product Android build is still `npm run check:android`.

The demo app loads the local staff website, `http://localhost:5175`, and uses local HTTP only
for this debug demo. For a USB-connected Android device with debugging authorized, manually run:

```sh
adb reverse tcp:4002 tcp:4002
adb reverse tcp:5175 tcp:5175
```

Start the demo API/web, install the `.demo` APK manually, and use the displayed demo logins.
Loopback QR links work on that forwarded device; they do not work on arbitrary phones or a
public website. USB authorization, installation and physical printing are manual checks.

## Next milestone

Private visitors need a trusted workspace allocator, separate databases/roles, separate uploads,
URLs and secrets, owner-scoped reset, hard expiry checks and cleanup of databases/files/processes.
Do not infer tenant isolation from IDs, browser storage, a branch ID or this singleton marker.
Hosting providers and free-tier tradeoffs remain undecided. No hosting, billing or packages
are introduced by this local milestone.
