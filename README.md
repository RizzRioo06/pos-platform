# pos-platform

Configurable POS and shop management software for tea shops, cafés, and similar businesses.

This is the independent commercial product repository. The application was imported from
the source commit recorded in [SOURCE_PROVENANCE.md](SOURCE_PROVENANCE.md), with fresh Git
history. Customer uploads, operational records, and deployment runbooks are excluded.

## Current status

Phase 1: sanitized source import. This is not a deployable product release yet.
Legacy shop labels, fixed location selection, and operating assumptions still need the
configuration work described in [the import report](docs/PHASE1_IMPORT.md).

The repository contains the existing React/Vite frontend, Express/Prisma/PostgreSQL
backend, Android application, migrations, and automated tests. Existing feature logic
is retained; import-specific changes are accounted for in the source manifest.

Do not start the application, seed a database, or deploy the inherited templates before
Phase 2 establishes validated local deployment configuration. Former production origins
have been replaced with deliberately non-routable `example.invalid` placeholders.

## Import verification

```sh
python3 scripts/check-import.py
```

The checker verifies source accounting, migrations, excluded artifacts, asset references,
and selected secret patterns in proposed files and reachable product history. It prints
locations and categories, never matched values. It is not a comprehensive secret scanner.

Build and automated-test evidence is recorded in the import report. UI end-to-end and
physical-printer checks are reserved for the manual acceptance checklist after local setup.

## Product boundaries

- One product codebase; customer-specific behavior comes from configuration.
- Start with separate shop deployments and databases.
- Keep product identity, shop settings, deployment configuration, and demo fixtures separate.
- Preserve existing feature access; billing and package restrictions are out of scope.
- The original client repository and all client infrastructure remain unchanged.

The source [MIT license](LICENSE) and bundled font notices are retained.
