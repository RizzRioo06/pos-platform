# pos-platform

Configurable POS and shop management software for tea shops, cafés, and similar businesses.

This is the independent commercial product repository. The application was imported from
the source commit recorded in [SOURCE_PROVENANCE.md](SOURCE_PROVENANCE.md), with fresh Git
history. Customer uploads, operational records, and deployment runbooks are excluded.

## Current status

For a disposable free Render trial, use [the Render deployment guide](docs/RENDER_TEMPORARY_DEMO.md).
It packages the built frontend and API into one service with a public demo entrance and a separate
temporary PostgreSQL database. Custom uploads are ephemeral; the existing VPS deployment remains available.

A kitchen service screen is available on the feature branch for local demo trials: optional
paper or screen routing, live preparation/ready/handover progress, added-item tickets and
cancellation acknowledgement. See [the kitchen workflow and acceptance guide](docs/KITCHEN_SERVICE_SCREEN.md).

Phase 8 adds a protected shared hosted demo with dedicated containers/database/uploads,
generated secrets and HTTPS proxy configuration, guarded reset, backup and restore tooling.
Start with [the hosting guide](docs/HOSTING_READY.md); validation is recorded in
[the hosted demo report](docs/PHASE8_HOSTED_DEMO.md). The operator supplies the real hostname
and handles VPS/DNS/certificates. No external service has been deployed by this coding agent.

Phase 7 shared UI foundation: reusable controls, fields, panels and dialog behavior now serve
login, shop settings and common confirmation/payment dialogs using the current colour scheme.
See [shared UI guidance](docs/SHARED_UI.md) and the Phase 7 [manual checks](docs/MANUAL_ACCEPTANCE.md).
The broader screen-by-screen adoption continues after review of this first milestone.

Phase 6: private local visitor workspaces with separate databases, roles, uploads and app
processes; owner reset/end, idle/hard expiry and guarded cleanup/recovery. Start the launcher
using [the visitor guide](docs/VISITOR_WORKSPACES.md).

The independent Phase 5 shared demo remains available through [the demo guide](docs/DEMO_LOCAL.md).
Normal shop development remains in [local development](docs/LOCAL_DEVELOPMENT.md). Existing theme
styles and feature access are retained. Private visitor hosting/provider adapters remain pending;
see [hosting research](docs/HOSTING_OPTIONS.md). The [original handoff](docs/HOSTING_HANDOFF.md)
records the same-VPS proposal; the hosting guide now covers the shared protected release.

The repository contains the existing React/Vite frontend, Express/Prisma/PostgreSQL
backend, Android application, migrations, and automated tests. Existing feature logic
is retained; import-specific changes are accounted for in the source manifest.

Local setup generates separate development and test credentials, databases, and upload
directories. API, Socket.IO, public/QR origins, and cache namespaces are validated before
use. Production configuration requires explicit HTTPS origins and a generated secret.

## Import verification

```sh
python3 scripts/check-import.py
```

The checker verifies the historical import snapshot against its manifest, plus excluded
artifacts, current asset references, and selected secret patterns in proposed files and
reachable product history. It prints
locations and categories, never matched values. It is not a comprehensive secret scanner.

Build and automated-test evidence is recorded in the [Phase 6 report](docs/PHASE6_VISITOR_LIFECYCLE.md).
The demo and branding checks in [manual acceptance](docs/MANUAL_ACCEPTANCE.md) are ready.
Full workflow and physical-printer acceptance still require fictional records and compatible hardware.

## Product boundaries

- One product codebase; customer-specific behavior comes from configuration.
- Start with separate shop deployments and databases.
- Keep product identity, shop settings, deployment configuration, and demo fixtures separate.
- Preserve existing feature access; billing and package restrictions are out of scope.
- The original client repository and all client infrastructure remain unchanged.

The source [MIT license](LICENSE) and bundled font notices are retained.
