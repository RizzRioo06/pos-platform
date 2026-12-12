# pos-platform

Configurable POS and shop management software for tea shops, cafés, and similar businesses.

This is the independent commercial product repository. The application was imported from
the source commit recorded in [SOURCE_PROVENANCE.md](SOURCE_PROVENANCE.md), with fresh Git
history. Customer uploads, operational records, and deployment runbooks are excluded.

## Current status

Phase 5: a dedicated local demo with reviewed menu photos, fictional operational fixtures,
public demo accounts, simulated-payment labels and a guarded seed/reset workflow.
Follow [the local demo guide](docs/DEMO_LOCAL.md) to start it. The normal shop-development
workflow remains in [local development](docs/LOCAL_DEVELOPMENT.md).

This is not a hosted commercial demo yet. Private visitor workspaces, reset controls in the
browser, expiry/cleanup and provider selection remain the next milestone. Existing theme
styles and feature access are retained.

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

Build and automated-test evidence is recorded in the [Phase 5 report](docs/PHASE5_DEMO_FOUNDATION.md).
The demo and branding checks in [manual acceptance](docs/MANUAL_ACCEPTANCE.md) are ready.
Full workflow and physical-printer acceptance still require fictional records and compatible hardware.

## Product boundaries

- One product codebase; customer-specific behavior comes from configuration.
- Start with separate shop deployments and databases.
- Keep product identity, shop settings, deployment configuration, and demo fixtures separate.
- Preserve existing feature access; billing and package restrictions are out of scope.
- The original client repository and all client infrastructure remain unchanged.

The source [MIT license](LICENSE) and bundled font notices are retained.
