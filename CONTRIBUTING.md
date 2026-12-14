# Contributing

Work in this repository on a feature branch from `main`. Keep changes focused and preserve
the existing React, Express, Prisma, and native Android structure.

Never commit secrets, customer records, uploads, database dumps, signing material, or the
reference checkout. Run `python3 scripts/check-import.py` for this initial import. Future
product changes should use appropriate targeted tests and keep source provenance intact.

Use a dedicated local test database for database-backed tests. Never run seed, cleanup,
backup/restore, or deployment commands against a client environment. UI end-to-end and
physical hardware acceptance are performed manually using the product checklist.

Do not push product changes to the original repository. Infrastructure changes and
deployment require explicit user authorization.
