# Product repository instructions

- The product root is this directory, not the ignored `ahnyarhouse_pos/` reference checkout.
- Treat the reference checkout as read-only. Never change its files, Git metadata, or remotes.
- The only authorized product remote is `https://github.com/RizzRioo06/pos-platform.git`.
- Never access client VPSs, domains, databases, deployed APIs, or other infrastructure.
- Preserve existing features and the current React/Express/Prisma/Android architecture.
- Separate product identity, database-backed shop preferences, deployment configuration,
  and fictional demo fixtures. Audit existing settings before adding configuration.
- Use separate shop deployments/databases initially; cache or branch IDs do not isolate businesses.
- Keep all existing feature access. Do not implement billing or package restrictions.
- Keep changes scoped to the current milestone. Record import exceptions in the manifest/report.
- Never run inherited app, seed, cleanup, or deployment commands before their target configuration
  is verified. Database-backed tests require a dedicated product test database.
- Run appropriate automated checks. Give the user concise manual UI end-to-end and physical
  printer/Android test steps when those checks are ready; avoid lengthy automated browser work.
- Preserve applied migration filenames/bytes, license notices, font notices, and hardware protocol
  identifiers. Customer-specific identifiers and artwork must not be reused as product defaults.
