# Phase 3: configurable shop profile

## Configuration boundaries

The product identity is defined in `frontend_pos/src/config/product.ts`. Customer identity
is stored in the existing singleton `ShopSettings` record within each deployment's own
database. Backend secrets, URLs, upload storage, and timezone remain deployment configuration.
Dedicated fictional demo fixtures and temporary visitor workspaces remain later work.

The existing application colours, typography and theme styles are retained. Product labels
in the staff sidebar/login now use the neutral software identity. This milestone does not
add a colour/theme editor or new design system.

## Existing settings extended

The existing name, address, phone, tax ID, Wi-Fi details, map link, Facebook link and public
price visibility are retained. The additive migration adds:

- `logoUrl`: an uploaded PNG, JPEG or WebP path in the deployment's image storage.
- `email` and `websiteUrl`: public contact information.
- `receiptHeader` and `receiptFooter`: plain-text receipt-profile messages.
- `publishGuestWifi`: explicit publication choice, defaulting to false.

New shops receive the neutral name `Your shop`. Existing names and other values are not
rewritten. All 46 inherited migrations remain unchanged; the new migration is additive.
A database constraint prevents published Wi-Fi without a nonblank network name.

Timezone is already supplied by deployment configuration. Currency/hours and other operational
consumers retain their existing behaviour; duplicate inactive controls were not introduced.
The currently supported shop-level operating preferences are public price visibility and
explicit guest Wi-Fi publication. Printer/device preferences remain in their existing settings.

## API contracts

| Endpoint | Access | Returned data |
| --- | --- | --- |
| `GET /api/v1/settings/shop` | Public | Explicit public contact/branding fields; optional published guest Wi-Fi |
| `GET /api/v1/settings/shop/admin` | Admin | Complete editable shop profile, including private Wi-Fi details |
| `GET /api/v1/settings/shop/receipt` | Authenticated staff | Receipt identity/contact/tax/header/footer fields; no Wi-Fi credentials |
| `PATCH /api/v1/settings/shop` | Admin | Validated partial profile update |
| `GET/PATCH /api/v1/settings/showcase` | Public read/admin write | Existing public-price preference |

Settings responses use `Cache-Control: no-store`. Reads return defaults without inserting
database records. Unpublished Wi-Fi fields, tax/receipt administration data, and publication
flags are excluded from the public response. Guest Wi-Fi is returned only under `guestWifi`
when explicitly enabled; disabling sharing retains the credentials privately for the admin.
Customer information and table QR prints use that same publication choice.

PATCH preserves omitted fields and accepts null to clear optional fields. Unknown product,
theme, deployment or other fields are rejected. The profile editor sends only edited fields,
so saving contact details does not reset public-price visibility or unrelated settings.
Database write errors are reported without logging potentially sensitive update arguments.

## Settings editor

The existing Shop Profile section is extracted into a focused component. It provides logo
upload/removal, profile/contact fields, receipt-profile preview, masked Wi-Fi editing,
sharing opt-in, save and discard. It reuses the existing protected image-upload endpoint.
Failed loads offer retry rather than an editable fake default; failed saves retain the draft.
Receipt-preview text is rendered as text rather than injected HTML.

The customer shop-information page consumes the public profile, including the configured
logo/contact details and intentionally published guest Wi-Fi. New customer labels support
the existing English, Burmese and Thai language choices. The development command also now
honours Vite's configured host instead of overriding it with an inherited all-interface flag.

## Verification

Completed locally on December 12, 2026:

| Check | Result |
| --- | --- |
| Backend unit/validation/printing tests | 37 passed |
| Database-backed API tests, including shop-profile contracts | 48 passed |
| Frontend type checking and automated UI tests | 150 passed |
| Complete backend/frontend suite | 235 passed, 0 failed, 0 skipped |
| Native Android unit tests | 27 passed, 0 failed, 0 skipped |
| Backend/frontend builds and Android debug assembly | Passed |
| Local API/database, profile privacy, QR and Socket.IO smoke check | Passed |
| Additive migration | Applied to both isolated local databases |
| Original 46 migrations, license, provenance and reference checkout | Preserved |
| Heuristic file/history scan and whitespace check | Passed |
| Theme styles | No stylesheet changes |

Tests use the isolated local test database,
restore its previous shop profile, and delete only the logo fixture they uploaded. Two
fictional profiles are exercised sequentially through the same API without source changes;
this is configuration testing, not evidence of multiple-business isolation in one database.

## Remaining rollout

Phase 4 applies the profile consistently to remaining public/home/legal/metadata content,
all receipt and kitchen/delivery print paths, QR branding, and Android presentation. The
receipt profile is editable and previewable here; full printer consumption of its new fields
is part of that rollout. Existing print/device features remain available.

Broad currency/hours changes require all related order/report/UI consumers to be updated
consistently. Hosted demo fixtures, reset/expiry/cleanup, billing, hosting and infrastructure
deployment are not introduced by this milestone.
