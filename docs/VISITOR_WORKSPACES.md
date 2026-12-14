# Private local visitor workspaces

Phase 6 implements the visitor lifecycle locally. It uses a new isolated PostgreSQL cluster,
not the Phase 5 shared demo or any shop/client infrastructure. All listeners are loopback-only.
This is a browser-based local acceptance environment; do not expose it through a public proxy.

## Start this prepared workspace

Docker Desktop must be running. From the product root:

```sh
npm run visitors:db
npm run visitors:start
```

Open `http://127.0.0.1:5180` and choose **Create my demo workspace**. Provisioning applies the
existing migrations and fictional seed. The browser opens its private workspace automatically.
Use **Staff login** to see the same intentionally public demo accounts as Phase 5, or **Customer
view** for ordering. A second launcher tab can create another independent workspace.

The one-use entry link has a private secret in its URL fragment, which is removed before the
claim request. Do not paste or share that link. It expires after one minute and can only be
claimed once. After claiming, the browser has an HttpOnly session cookie. Returning to that
workspace origin in the same browser resumes it until expiry; the original link is not a
recovery key. Incognito/another browser needs its own workspace. Private QR URLs require that
same session; arbitrary phones cannot open them. Browser sessions and hardware tests are manual.

## First setup on another checkout

Install the existing backend/frontend dependencies, generate Prisma and start Docker Desktop.
Then:

```sh
npm run visitors:setup
npm run visitors:db
npm run build --prefix backend_pos
npm run visitors:build
npm run visitors:start
```

Setup creates ignored `.env.visitors.local` and `.local/visitor-demo/` with generated secrets and
private permissions. It refuses overwrites. The visitor frontend is built once to the owned
`.local/visitor-demo/web/`; each authenticated gateway injects only public deployment values.
After changing frontend code, stop the manager and run `visitors:build` again. After backend
changes, rebuild the backend before restarting. The manager runs compiled backend code.

| Resource | Local target |
| --- | --- |
| Compose project / volume | `pos-platform-visitors` / `pos-platform-visitors_visitor_data` |
| PostgreSQL | `127.0.0.1:55435` |
| Control database / administrator | `pos_visitor_control` / `pos_allocator` |
| Launcher | `http://127.0.0.1:5180` |
| Workspace browser origins | `http://127.0.0.1:5200` through `:5203` |
| Internal workspace APIs | `127.0.0.1:4200` through `:4203` |
| Each database / restricted role | `pos_ws_<random workspace ID>` |
| Private journal | `.local/visitor-demo/records/<ID>.json` |
| Each owned filesystem root | `.local/visitor-demo/workspaces/<ID>/` |

Keep the generated configuration and journals private. They contain infrastructure credentials.
Do not delete journals to free capacity: they are the recovery and ownership records. Do not
reuse this cluster for real shops. The allocator has administrative permissions only in this
dedicated disposable cluster; individual app processes receive their own restricted role.

## Limits and visitor controls

Defaults in `.env.visitors.local`:

- Two simultaneous workspaces; supported local capacity is one to four.
- Thirty minutes idle expiry and two hours hard expiry from creation.
- Four launcher creation attempts per minute from the loopback client; only one HTTP
  provisioning request runs at a time. Requests over capacity receive a retry message.
- Six resets per workspace, at least 30 seconds apart. Reset does not extend hard expiry.
- A 12 MiB proxy request ceiling, 256 MiB Node heap per app process and 12 database connections
  per workspace role. These are local controls, not complete OS/container resource isolation.
- Uploads over 20 MiB or 1,000 files, or a database over 64 MiB, expire the workspace. Storage
  checks are sampled approximately every 30 seconds; these are not hard disk quotas. The
  dedicated PostgreSQL container also has memory/CPU/process limits.

Trusted pointer/key interaction sends an activity heartbeat at most once per minute. Background
runtime polling and Socket.IO traffic do not extend idle time. Activity never extends the hard
deadline and cannot revive an expired workspace. Losing the owner cookie also requires a new
workspace. **End workspace** starts cleanup early and returns to the launcher.

**Reset my workspace** asks for confirmation, blocks access while restoring, stops its API and
revokes sockets, restores fictional data/uploads, then rotates the owner cookie, JWT secret,
gateway secret and generation. Old logins, cart references and server print jobs are invalid.
Only that workspace changes. Stop any physical print activity first: a document already sent
to a printer cannot be recalled. If reset fails, the workspace expires and cleanup is attempted.

Expiry denies new gateway/API/print access immediately on the next request. Existing sockets
and app processes are closed by the one-second lifecycle checks. In-flight work accepted
before expiry may finish before shutdown. Each app additionally requires a fresh manager lease;
manager loss stops orphan app processes within approximately 13 seconds. Raw internal API ports
require a private gateway secret, even if the caller knows a demo login/JWT.

## Cleanup and recovery

Cleanup is attempted immediately on expiry, end, failed provisioning or normal manager shutdown.
Failed cleanup retries after ten minutes by default. It verifies exact derived names, journal
identity/nonce, root ownership, database/role ownership and filesystem paths before deletion.
It terminates owned database sessions, drops the owned database/role, removes its owned files
and finally removes its journal. It never kills an arbitrary saved PID. A PostgreSQL advisory
lock prevents a second manager using this cluster.

Restart deliberately expires and cleans all journaled workspaces; it does not resume sessions.
Journals use atomic replacement and filesystem synchronization. Cleanup is idempotent across
partial removal and recoverable provisioning failures. A missing/corrupt ownership proof, an
unmarked directory created in a narrow crash window, damaged journal or manually changed
database owner requires operator review. Cleanup retains those resources rather than guessing.
Their slot remains reserved, and a redacted diagnostic identifies the workspace ID. Restore
proofs from trusted local evidence and restart for retry; do not loosen checks or blindly delete
a database/folder. This is not a transactional filesystem/database allocator or a backup system.

Stopping the manager with Ctrl-C closes its workspaces and attempts cleanup. The empty cluster
volume remains for the next run. No cleanup action touches the development/test/shared-demo
databases or the read-only source checkout.

## Verification

With the manager stopped and no current visitor workspaces:

```sh
npm run test:visitors
```

This uses only the disposable visitor cluster, refuses existing workspaces and intentionally
tests a manager crash. It checks simultaneous allocation, role/data/socket/upload isolation,
owner reset, expiry, storage limits, cleanup refusal/retry and restart recovery. It leaves no
visitor databases, roles or workspace folders. Private failure diagnostics stay under the
ignored visitor root. Full UI and hardware checks remain in `MANUAL_ACCEPTANCE.md`.

## Hosting and Android boundaries

The normal shop application and separate Phase 5 Android demo remain available. Native visitor
enrollment is not implemented: background native HTTP clients do not inherit this browser's
private cookie. Use the browser lifecycle here, and use the separate Phase 5 APK for native
printing tests. Hardware transports available to the browser remain configurable and opt-in.

Public hosting needs a provider adapter, HTTPS wildcard workspace origins, Secure host-only
cookies, persistent control state, externally scheduled cleanup, per-workspace container/process
supervision and tested capacity/abuse controls. Changing local binds or forwarding ports does
not provide those. See `HOSTING_OPTIONS.md` for current provider research; no account/service,
domain, deployment, push, billing or feature package is created by this milestone.
