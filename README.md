# pos-platform

Configurable POS and shop management software for tea shops, cafés, and similar businesses.

This is the independent commercial product repository. The application was imported from
the source commit recorded in [SOURCE_PROVENANCE.md](SOURCE_PROVENANCE.md), with fresh Git
history. Customer uploads, operational records, and deployment runbooks are excluded.

## Current status

Phase 3: configurable shop profile with public/admin/staff response boundaries. Follow
[local development](docs/LOCAL_DEVELOPMENT.md) for safe setup, startup, and testing.
This is not a commercial release yet: applying the profile to all public/printing/Android
surfaces, configurable locations, demo fixtures and temporary visitor workspaces remain in
later milestones. The current colours and layout conventions are retained.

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

Build and automated-test evidence is recorded in the [Phase 3 report](docs/PHASE3_SHOP_PROFILE.md).
UI end-to-end and physical-printer checks use the manual acceptance checklist once fictional
shop fixtures and configuration are ready.

## Product boundaries

- One product codebase; customer-specific behavior comes from configuration.
- Start with separate shop deployments and databases.
- Keep product identity, shop settings, deployment configuration, and demo fixtures separate.
- Preserve existing feature access; billing and package restrictions are out of scope.
- The original client repository and all client infrastructure remain unchanged.

The source [MIT license](LICENSE) and bundled font notices are retained.
