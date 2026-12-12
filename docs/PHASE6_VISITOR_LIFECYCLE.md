# Phase 6: private visitor lifecycle

Implemented locally on December 13, 2026, from Phase 5 commit `77aef4c` on a separate product
branch. No application migration, source-client change, push or external deployment is required.

## Delivered

- `compose.visitors.yml`: dedicated local PostgreSQL cluster, role and volume on loopback
  port 55435, with container limits. Development, test and the running shared demo are separate.
- `scripts/visitors/config.mjs` and `visitor-command.mjs`: private setup, owned filesystem
  checks, atomic/synchronized journals, one-time frontend build and local manager startup.
- `scripts/visitors/manager.mjs`: bounded allocation, separate restricted database roles,
  per-workspace secrets/processes/uploads, migration/fictional seeding, lifecycle state,
  owner reset/end, rate/capacity/storage controls, expiry and ownership-checked cleanup/retry.
  Journals precede provisioning. A cluster advisory lock prevents concurrent managers.
- `scripts/visitors/web.mjs`: local launcher and separate browser origins, one-use fragment
  entry links, HttpOnly owner sessions, Host/Origin checks, private HTTP/WebSocket proxying,
  public-only frontend configuration, uncached private assets and same-origin lifecycle actions.
- Backend demo target/seed/runtime modules: explicitly validated visitor targets alongside the
  existing shared-demo target. Schema and original migrations remain unchanged. Workspace apps
  require a private gateway secret and a live lease on HTTP/print access and socket admission;
  expired/orphan sockets/processes stop. Reset rotates secrets and the existing demo generation.
- Frontend visitor bootstrap, runtime guard and `WorkspaceControls.tsx`: private deployment
  injection, staff/customer navigation, expiry estimate, interaction-only idle extension,
  reset confirmation and end action. Public catalogue/profile reads use the private owner cookie
  only for the current visitor gateway; normal public deployments still omit credentials.
- Hosting/provider research with current primary-source links in `HOSTING_OPTIONS.md`.
  Providers remain undecided; none is treated as a drop-in host for the local implementation.

## Defaults and operational boundaries

Two simultaneous workspaces; 30-minute idle and two-hour hard expiry; immediate cleanup with
ten-minute failed-cleanup retries. Background polling/live updates do not prolong idle time.
Reset is owner-scoped and limited to six per workspace, at least 30 seconds apart. End frees
capacity early. All existing shop features remain accessible; billing/packages and theme
redesign are not introduced.

The allocator uses one trusted local host with separate app processes, databases, roles and
upload roots. This is data/access isolation, not OS/container isolation against a compromised
app process. Storage limits are sampled controls, not hard disk quotas. Filesystem/SQL changes
are not one atomic transaction. Missing/damaged ownership evidence is quarantined for review.
Restart expires and cleans journaled workspaces rather than resuming visitor sessions. A dead
manager's apps stop after their short leases lapse. See `VISITOR_WORKSPACES.md` for recovery limits.

The visitor lifecycle is browser-based. The independent Phase 5 Android demo remains the path
for native hardware acceptance; visitor-cookie enrollment for native background clients is
not added. Private loopback QR links work only with the workspace browser session.

## Verification

| Check | Result |
| --- | --- |
| Full backend regression | 94 passed, no failures/skips |
| Frontend regression | 174 passed, no failures/skips, including private public-read cookie coverage |
| Dedicated visitor integration | 12 lifecycle scenarios passed; no visitor resources remain |
| Normal local shop smoke | Passed: API, privacy, QR, CORS, auth and socket boundaries |
| Backend and normal/visitor frontend builds | Passed; final visitor build includes cookie correction |
| Normal Android debug build/native tests | Passed; 32 native tests, no failures/skips; source/protocol identifiers unchanged |
| Shared Phase 5 destructive reset regression | Refused because the user's demo API is running; its session/data were preserved |
| Import/proposed files/history heuristic scan | Passed; final staged/history checks run before local commit |
| UI, phone scanning and physical hardware | Pending user manual acceptance |

The integration suite uses real local databases/roles and app processes. It verifies simultaneous
visitors, capacity refusal, one-use links, private cookies, Host/Origin guards, direct-port
denial, restricted database access, cross-workspace JWT rejection, socket/event isolation,
settings/orders/uploads/print queues, owner reset, idle/hard expiry, quota cleanup, ownership
refusal/retry, failed provisioning rollback, early end and manager crash/restart recovery. It
refuses existing visitor workspaces and leaves no visitor resources after success.

## Next release work

Complete the manual acceptance checklist, select provider/budget/region/capacity, and implement
the hosted routing/provisioning/supervision adapter. Public hosting also requires HTTPS Secure
cookies, durable manager state, independent cleanup scheduling/monitoring, resource isolation
and measured abuse/capacity controls. Native visitor enrollment is separate work. Do not expose
the loopback allocator by forwarding ports or loosening its target guards.
