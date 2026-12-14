# Demo hosting handoff

Update: the shared protected hosting target is now implemented. Use
[HOSTING_READY.md](HOSTING_READY.md) for runnable setup, deployment, reset and restore steps.
The notes below preserve the original proposal and its distinction from private visitor hosting.

Planning context, December 15, 2026. The owner handles redesign; their friend handles
hosting and deployment. No server, DNS, database or deployment has been accessed or changed
to prepare this handoff. This is a proposed flow, not an executable deployment runbook.

## Requested environment and decisions

The owner reports an existing Hostinger KVM 2 VPS running Ubuntu 24.04 LTS, with production
at the supplied IP `187.53.130.213`. Their proposed demo uses the same VPS and a subdomain
of the existing domain. These infrastructure details have not been independently verified.
The actual domain, production directory, database name and process manager remain unknown.

Earlier [hosting research](HOSTING_OPTIONS.md) considered separate product infrastructure.
This document records the owner's later same-VPS proposal for their friend's assessment.
Repository instructions still prohibit this coding agent from accessing client infrastructure.

Separate deployments on one VPS can isolate application resources, but still share its CPU,
RAM, disk, kernel and potentially ingress. Resource exhaustion, a host outage or a privileged
compromise can affect both. The friend must verify spare capacity and set demo resource limits;
use separate hosting if the required production availability cannot tolerate that shared risk.

Choose the demo experience before implementation:

| Option | Visitor behavior | Hosting consequence |
| --- | --- | --- |
| Shared presentation demo | Visitors use one fictional shop and see each other's edits; an operator resets it. | Simpler first hosting target; proposed initial access is protected/invite-only. |
| Private visitor workspaces | Each visitor gets a temporary shop, database, role, uploads and session. | Requires a hosted allocator/gateway, workspace origins, quotas, expiry and reliable cleanup. |

The owner has not yet selected shared versus private, public versus protected access, or
manual versus scheduled resets. Do not silently replace private workspaces with a shared shop.
Existing feature access stays available; do not add billing or package restrictions.

## Current repository readiness

- Stack: React/Vite, Express/Node.js, Prisma/PostgreSQL, Socket.IO and an Android companion.
- The [shared demo](DEMO_LOCAL.md) and [private visitor workspaces](VISITOR_WORKSPACES.md)
  currently run locally with fictional data, demo labels and guarded reset/lifecycle behavior.
- `backend_pos/src/demo/target.ts` enforces development mode, exact loopback listeners,
  database identities, origins and owned upload paths. Frontend configuration also constrains
  demo origins to local targets. Public hosting needs an explicit, tested hosting adapter.
- `compose.demo.yml` and `compose.visitors.yml` provision local databases, not complete public
  demo stacks. `docker-compose.yml` is the normal shop template; it does not wire the demo
  flags, fixture/reset tooling or visitor manager into a hosted deployment.
- The frontend container's Nginx configuration does not route the API to the backend.
  The outer proxy must route API, Socket.IO and uploads explicitly.

Do not expose the current local launcher through a proxy or switch demo mode off to bypass
its checks. A production Node runtime and a simulated demo environment are separate concepts:
the hosted adapter must support both while retaining ownership and reset protections.

## Request flow

Example hostname only: replace `example.com` with the verified existing domain.

```mermaid
flowchart TD
    P[Existing production hostname] --> I[Existing VPS ingress: ports 80/443]
    D[demo.example.com] --> I
    I -->|Existing production virtual host| PROD[Existing production deployment and database]
    I -->|New demo virtual host with HTTPS| G[Demo access and routing layer]
    G -->|Pages and assets| WEB[Demo React frontend]
    G -->|API, Socket.IO and uploads| API[Demo Express backend]
    API --> DB[(Separate demo PostgreSQL instance)]
    API --> FILES[Separate demo upload volume]
```

For private workspaces, the demo routing layer must allocate and authenticate a workspace
before forwarding to its own app/database/uploads. Its controller uses only a dedicated demo
database cluster. This extra layer is not represented as an already implemented public service.

One public demo hostname is a proposed routing design, subject to testing the existing staff,
customer and QR routes. A separate demo API/staff hostname may be used if needed; every such
hostname needs its own DNS, certificate coverage and exact origin configuration.

## Operator sequence

1. **Inventory and recovery.** Confirm the real production domain/path, database engine/name,
   web server or hosting panel, Docker/PM2/systemd usage, ports and resource headroom. Record a
   production baseline. Take the requested VPS snapshot plus appropriate database/configuration
   backups and verify recovery instructions. Keep private details out of Git and this document.
2. **Prepare the hosted release.** Finish and review the hosting adapter locally. Preserve
   existing workflows, DEMO labels, simulated confirmations and server-owned print flags.
   Audit all outbound integrations, jobs and hardware connections; use mocks/sandboxes or
   disable real delivery. Confirm no production payment destination or printer is configured.
3. **Provision demo resources.** Deploy a reviewed product commit from
   `https://github.com/RizzRioo06/pos-platform.git` into a new directory, such as
   `/srv/pos-platform-demo`. Do not use the ignored reference checkout. Use a unique Compose
   project or separate process/service names, demo-only network, separate PostgreSQL instance,
   restricted application role, upload volume and private environment file. Do not mount
   production files, secrets, databases or the Docker socket into demo apps. If Redis is needed,
   give the demo its own instance; cache/branch IDs do not isolate businesses.
4. **Configure and initialize.** Generate new DB credentials, JWT/session secrets and any
   gateway secrets. Configure exact HTTPS public/API/Socket.IO/QR origins, CORS and the actual
   trusted-proxy topology. Keep session cookies host-only where applicable; never use a parent
   domain cookie shared with production. Frontend `VITE_*` values are public build inputs and
   must contain no secrets. Verify resolved targets and ownership before running demo migrations
   and fictional seed commands. Never restore a production dump or copy private uploads.
5. **Start privately.** Use unused host ports and loopback bindings for proxy upstreams;
   PostgreSQL should stay on the demo network with no public listener. Check health, login,
   fixtures, storage isolation and resource limits before exposing the demo. Build artifacts
   away from the busy VPS where practical, and cap memory, CPU, processes, logs and storage.
   Compose project names scope resources; explicit bindings still determine exposure.
   [Docker project names](https://docs.docker.com/compose/how-tos/project-name/),
   [port publishing](https://docs.docker.com/engine/network/port-publishing/).
6. **Add DNS and ingress.** After verifying domain control and the server IP, add only the
   demo A record: host `demo`, value `187.53.130.213`. Configure a new virtual host using the
   existing ingress system; do not install a competing service on ports 80/443 or replace the
   production host. Route `/api/`, `/socket.io/` (including WebSocket upgrades), and `/uploads/`
   to the demo backend; route frontend pages/assets to the demo frontend with SPA fallback.
   Review forwarded headers, request limits and timeouts. With Nginx, validate the complete
   configuration before a graceful reload. [Nginx test/reload](https://nginx.org/en/docs/switches.html).
7. **Enable HTTPS and access controls.** Issue a certificate for the demo hostname, configure
   renewal and redirect normal HTTP traffic to HTTPS. HTTP-01 validation requires port 80;
   wildcard workspace certificates require a suitable DNS-01 setup. Do not stop production
   ingress to obtain a certificate. Apply authentication/rate limits to the API and sockets as
   well as pages, plus upload/storage limits and no-index headers. Prevent access to environment
   files, logs, backups, source maps and source trees. Public demo logins are sample accounts,
   not a protection boundary. [ACME challenges](https://letsencrypt.org/docs/challenge-types/).
8. **Accept and hand over.** Check both deployments, rehearse demo-only restart/reset/rollback,
   and record the deployed commit, demo resource names, maintenance owner and recovery location.
   Open visitor access only after the isolation and integration checks pass.

## Updates, resets and rollback

Redesign flow: local product changes → appropriate automated checks → reviewed commit/release
→ friend deploys that release to the demo only → short manual acceptance. No production update
is implied. Pin release images so another build cannot silently replace the demo's version.

Reset flow: operator or authenticated workspace owner → block access/stop affected demo app
and print activity → verify exact DB/upload ownership → guarded fictional-data reset → rotate
affected sessions/generation → restart and verify. Reset never targets production. Current
local reset commands are not hosted instructions; adapt and test their protections first.
If scheduled resets are chosen, the scheduler must use those same guards and demo-only targets.
Give demo backups a separate destination, credentials and retention, including uploads/ownership
metadata where required. Private visitor sessions may be disposable, but control/recovery state
must survive long enough to clean up orphaned resources.

For a failed demo release, restore its previous image/configuration and compatible demo backup
if a migration changed the schema. For an ingress issue, disable only the new demo virtual host
or restore the saved ingress configuration, validate and reload, then check production. Avoid
global container cleanup, all-app process-manager restarts or host-wide service replacement.
Restoring a whole-VPS snapshot can rewind real sales made after the snapshot: it is a separately
coordinated disaster-recovery action, not the normal rollback for a demo problem.

## Acceptance evidence

- Friend confirms production health before/after ingress changes and demo restart/reset.
- Demo HTTPS, staff/customer routes, QR destinations and Socket.IO all resolve to demo services.
- Only fictional data exists; demo DB role/network/files cannot reach production resources.
- Sales/payment confirmations remain simulated; no real notifications, webhooks or print jobs
  are delivered by default. DEMO labels persist on screens, receipts and report exports.
- Demo settings, uploads and resets remain isolated. If private workspaces are selected, also
  verify two-visitor data/session/upload isolation, expiry, abuse limits and cleanup recovery.
- Demo can restart/update independently, resource limits are measured, certificate renewal is
  checked, and demo-only rollback is documented. Same-host failure risk remains acknowledged.
- Run the relevant checks against dedicated disposable product targets; follow
  [manual acceptance](MANUAL_ACCEPTANCE.md) for concise UI and opt-in printer/Android checks.
  The current local debug APK is not a hosted Android release; never retarget a production APK.

The friend should return the selected demo experience, hostname/routing plan, deployment method,
resource budget, access policy and reset schedule before a runnable hosting configuration is made.
