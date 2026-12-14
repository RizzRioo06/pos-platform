# Hosted demo: first deployment

This release packages one **shared, protected demo shop**. All POS features remain available;
visitors see each other's fictional edits. A separate access password protects pages, APIs,
uploads and Socket.IO before visitors reach the sample POS login. Private per-visitor hosting
is a different deployment; the existing local visitor workspaces remain available unchanged.

The owner handles product changes. Their friend operates the VPS/DNS/certificates. No client
infrastructure is accessed by the coding agent. The previous proposal is in
[HOSTING_HANDOFF.md](HOSTING_HANDOFF.md); this document supersedes its implementation-pending
notes for the shared hosted target.

## What is implemented

`compose.hosted.yml` runs PostgreSQL, the Express API and the React-serving access gateway.
A separate maintenance image applies the original migrations and fictional fixtures. There
are no automatic migrations or resets on API startup. Generated credentials are independent
and stored under the ignored, private `.local/hosting/` directory.

| Resource | Hosted target |
| --- | --- |
| Compose project | `pos-platform-hosted-demo` |
| Database / application role | `pos_platform_hosted_demo` / `pos_hosted_demo` |
| Migration role | `pos_demo_owner`; available only to the database/maintenance services |
| Data volumes | `pos-platform-hosted-demo_hosted_database`, `pos-platform-hosted-demo_hosted_uploads` |
| Persistent upload tree | `/app/demo/uploads` inside the dedicated upload volume |
| Gateway host listener | `127.0.0.1:5188` by default; configurable during setup |
| API/database host listeners | None |
| Public URL, API, QR and Socket.IO | The one HTTPS hostname supplied at setup |

The API and database join only an internal Docker network, without an Internet route or
production network attachment. The API has a restricted database role and no production
credentials. This code has manual cash/PromptPay confirmations, not a payment-provider client;
demo mode forces simulation markers on confirmations and prints. It does not deliver email,
SMS, messaging or ERP notifications. Do not add such credentials or connect production print
agents. Compatible browser/hardware printing remains opt-in and initially uses previews.

The gateway uses a Secure, HttpOnly, host-only cookie lasting 12 hours; POS JWT headers remain
independent. It checks the public Host and forwarded HTTPS scheme, requires same-origin writes,
limits access attempts to 10/minute/IP, general requests to 600/minute/IP and WebSocket upgrades
to 30/minute/IP, with a global cap of 64 upgraded connections. Hidden files/source maps are
blocked and responses are no-store/no-index. Existing POS authorization and login limits remain.
The outer proxy must replace forwarded headers exactly as the generated Nginx file does.

## Before the friend starts

Confirm the actual domain and production paths/services, existing ingress ownership of ports
80/443, unused loopback port, current Docker/Compose support, disk space and resource headroom.
The supplied VPS IP is operator-provided context, not a verified address. Take a VPS snapshot
and suitable production database/configuration backups with a recovery plan before VPS changes.
Never put production secrets or dumps in this checkout.

Use a new deployment directory and the product repository only:
`https://github.com/RizzRioo06/pos-platform.git`. Select a reviewed commit. Do not use the
ignored reference checkout. Host prerequisites are Node.js 22+, Docker Engine with Compose v2+
and an existing configured HTTPS ingress; the commands below assume systemd-managed Nginx
and Certbot. If a panel, Apache or another proxy owns ingress, use its configuration workflow
with the same hostname, loopback upstream and forwarded headers; do not install a competing
web server or replace existing production routing.

Runtime limits are 512 MiB/0.75 CPU each for API and PostgreSQL, 256 MiB/0.5 CPU for the gateway;
maintenance has a 768 MiB/1 CPU cap. Logs rotate at two 5 MiB files per service. Image builds need
additional transient RAM/disk; build off the live server if it lacks headroom. Volumes are
separate storage, not hard disk quotas. Monitor host free space, database/upload size and backup
retention. A shared host still shares kernel, disk and availability risk with production.

## Generate the actual configuration

Run from the dedicated product checkout. Install the backend tooling dependencies without
loading production settings; no database commands run during this step:

```sh
npm ci --prefix backend_pos
read -r DEMO_HOSTNAME
npm run hosting:setup -- --hostname="$DEMO_HOSTNAME"
npm run hosting:check
```

Enter the real lowercase demo hostname at the `read` prompt. This is the only site-specific
input; the generator produces real random credentials, frontend build values and complete
Nginx files. Reserved example/test hostnames are rejected. If port 5188 is occupied, add
`--port=5189` if that port is unused to setup. Setup refuses to overwrite
existing credentials; keep `.local/hosting/` private, never commit or publish it. Do not source
an inherited environment file or reuse any client credentials.

## Build and start the isolated stack

```sh
npm run hosting:build
npm run hosting:up
npm run hosting:status
```

Build pulls current base images and rebuilds without cached layers so OS security updates are
applied; allow time and resource headroom for a fresh build. It generates a unique image release
tag. If an existing deployment has a pending new
build, `up`, `backup` and `reset` refuse to deploy it accidentally; use `hosting:update`. `up` verifies the generated target, creates only
this project's database/network/volumes, runs migrations and idempotent fictional seeding,
then waits for API/gateway health. The backend refuses the wrong database host/name/role,
upload path, origin or disabled demo flags. Existing volumes are never silently reseeded.
A nonempty database without its demo ownership marker is refused.
Hosting mutations use an exclusive operation lock. If a crash leaves
`.local/hosting/operation.lock`, verify its PID is no longer running and that no maintenance
container is active before removing that one stale lock file; never remove database/upload markers.

At this point the gateway is loopback-only and rejects ordinary HTTP app access. It is not
intended to be opened by public IP/port. The generated files do not change server ingress.
Do not use generic Compose commands from another directory, global prune, or `down --volumes`.

## DNS, certificate and Nginx

In the existing domain's DNS, create an A record for the selected demo hostname pointing to
the verified VPS IP (the owner's supplied value was `187.53.130.213`). Leave production records
unchanged. Remove/correct any stale demo AAAA record if IPv6 is not configured for this server.
Wait for DNS to resolve correctly before requesting a certificate.

The following installs only the demo server block. First verify that the named destination
files/symlinks do not belong to another service. The bootstrap block serves only ACME challenges:

```sh
sudo install -d -m 755 /var/lib/pos-demo-acme
sudo install -m 644 .local/hosting/nginx-bootstrap.conf /etc/nginx/sites-available/pos-platform-demo
sudo ln -s /etc/nginx/sites-available/pos-platform-demo /etc/nginx/sites-enabled/pos-platform-demo
sudo nginx -t
sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/lib/pos-demo-acme -d "$DEMO_HOSTNAME"
```

Only reload after a successful configuration test. Keep existing production hosts and
certificates in place. The HTTP-01 challenge uses port 80; never stop production ingress to
obtain this certificate. [Let's Encrypt challenges](https://letsencrypt.org/docs/challenge-types/).

Activate the generated HTTPS block after certificate issuance:

```sh
sudo install -m 644 .local/hosting/nginx-https.conf /etc/nginx/sites-available/pos-platform-demo
sudo nginx -t
sudo systemctl reload nginx
sudo install -m 755 deploy/hosted/renew-nginx.sh /etc/letsencrypt/renewal-hooks/deploy/pos-demo-nginx
sudo certbot renew --dry-run
```

Confirm the existing Certbot timer/scheduler is enabled. The deploy hook tests and reloads
Nginx after renewal. Review effects on the host's existing renewal workflow before installing
it. [Nginx validation/reload](https://nginx.org/en/docs/switches.html).

Open the configured HTTPS URL. Read `.local/hosting/access.txt` privately to obtain the access
password; share it with invited testers, not the public Internet. After access, `/` is the
customer presentation and `/login` is staff sign-in, with the intentional sample POS accounts
shown there. The banner identifies shared fictional data and simulated payments. QR links
use this same hostname; a second phone must pass the access gate in its own browser first.

## Updates, backups, reset and rollback

```sh
npm run hosting:backup
npm run hosting:build
npm run hosting:update
```

Deploy reviewed code into this demo checkout first. `update` stops only demo gateway/API,
backs up their current database/uploads/configuration and previously deployed release tag,
then applies migrations/idempotent seed and starts the new release. If any maintenance action
fails, access stays stopped so the operator can inspect/recover. `hosting:logs` shows recent
demo app logs; `hosting:status` shows its service state. The database remains independent.

Backups go to private `.local/hosting/backups/<generated-ID>/`, with database dump, upload
archive, configuration/secrets and a checksum manifest. The name printed by `hosting:backup`
is the actual ID. Copy these private backups to a separate protected destination; do not
serve them from the website. Keep their matching release images (or image archives) until the
rollback window closes. Do not prune them. A backup on the same VPS is not protection against
host/disk loss. No automatic reset or backup schedule is enabled for this first trial.

Stop physical printing and use the explicit database confirmation to reset:

```sh
npm run hosting:reset -- --confirm=pos_platform_hosted_demo
```

Reset first stops demo access/API and takes a backup, then restores owned fictional fixtures
and upload state. Database and upload ownership proofs are required. Staff JWTs, cart references
and queued server print jobs from the old generation become invalid. The access gate password
remains the same. No production target or local visitor workspace is involved.

To roll back, enter the generated backup folder name at the prompt:

```sh
read -r DEMO_BACKUP_ID
npm run hosting:restore -- --backup="$DEMO_BACKUP_ID" --confirm=pos_platform_hosted_demo
```

Restore verifies checksums, project/database ownership and matching database credentials,
creates a recovery backup of the current demo, restores the database and uploads together,
then selects that backup's configuration/release images and starts the demo. Keep the same
hostname and database passwords throughout the trial. Incomplete or mismatched backups are
refused. Interrupted restoration stays unavailable; use the recovery backup and operator
review rather than removing markers or bypassing guards.

For an ingress problem, disable only the new demo block or restore its saved configuration,
validate Nginx and reload, then check production. Whole-VPS snapshot restoration can rewind
real sales and is a coordinated disaster-recovery decision, not a normal demo rollback.
`npm run hosting:stop` stops only demo access/API, retaining the database and volumes.

## Verification before inviting visitors

Automated checks:

```sh
npm run test:unit
npm test --prefix frontend_pos
npm run test:hosting
npm run test:hosting:containers
npm audit --prefix backend_pos --audit-level=high
npm audit --prefix frontend_pos --audit-level=high
```

The container check creates a randomly named local `pos-platform-hosted-test-*` project with
new credentials, dedicated disposable PostgreSQL and upload volumes, and an ephemeral loopback
port. It uses no operator configuration or actual DNS. It builds and boots the real images,
checks access/login/Socket.IO/QR/data/network boundaries, resets and restores, and removes only
its own resources. Never point inherited database tests at a shop or the hosted demo database.

Manual checks (friend/operator):

1. Confirm production health before and after enabling the demo and restarting/resetting it.
2. Open HTTPS in a fresh browser: pages, API and uploaded images require the access gate.
   Enter the gate password; check customer view and staff login on desktop/mobile.
3. Add a fictional order, adjust inventory, simulate cash and PromptPay payment, inspect
   reports, edit settings and upload a fictional logo. Verify live updates in a second tab.
4. Reset with the operator command. Confirm fixtures return and stale staff logins/carts are
   cleared. Restore a backup and verify its previous settings/uploads/data return together.
5. Inspect 58/80 mm print previews, kitchen tickets, QR labels and report PDF for DEMO labels.
   Test a physical printer only on an explicitly selected nonproduction device. The existing
   local debug Android APK is still local-only; this browser release does not retarget it.
6. Confirm certificate renewal, resource headroom, private file exposure protection, backup
   destination and rollback. Do not open anonymous public access without reviewing capacity.

See [MANUAL_ACCEPTANCE.md](MANUAL_ACCEPTANCE.md) for the existing workflow/hardware checklist
and [PHASE8_HOSTED_DEMO.md](PHASE8_HOSTED_DEMO.md) for the recorded validation evidence.
