# Phase 4: shop branding rollout

## Delivered

- Public homepage, menu, locator, legal-draft headers, ordering pages and confirmation
  use the configured shop identity. Public metadata uses its name/logo; initial static
  HTML uses neutral product text until the profile loads. Legal drafts remain noindex
  and visibly unfinished. Existing colours, typography, layout classes and stylesheets remain.
- One public catalogue deployment is the default. `VITE_PUBLIC_SHOPS` supports 1–20
  `{id,label,apiUrl}` entries with a configured default ID, validated origins and unique IDs.
  Shop names/logos/contacts come from each deployment's public profile, with credentials
  omitted. Missing profiles use neutral identity and blank contacts, never another shop's data.
  This is a browsing catalogue of separate deployments, not tenant isolation.
- Featured cards use the first ten active catalogue items in catalogue order, without
  fixture-specific IDs. Search, pagination, language choices, carousel and shop selection remain.
- LINE contact is now an optional shop-profile field. Phone, Facebook, website, email and
  map contacts use configured values. Address-based map previews appear only with an address.
- Payment receipts and unpaid delivery slips use contact/tax/header/footer information across
  browser, Bluetooth, USB, network and intermediary-app paths. HTML is escaped; printer-control
  characters are stripped from profile text. Direct printing requires the authenticated profile
  read to succeed. Browser windows are reserved before that read to preserve the print gesture.
- Browser receipts and QR sheets display uploaded logos. Raw thermal receipts carry profile
  text; bitmap receipt logos are not added to those transports. Unicode profile text uses raster
  output on direct raw transports, retaining the selected item language. The existing bundled
  Myanmar font is explicitly loaded for browser-side raster rendering; font failure can be retried.
- Server-created queued receipts/slips carry an authoritative profile snapshot, excluding private
  Wi-Fi fields. Later profile edits do not change an already queued document. Native receipt
  builders consume the same fields. Existing operational kitchen-ticket layouts remain intact.
- Table QR SVGs contain the escaped shop name and an embedded uploaded raster logo where available.
  Missing logo files do not prevent a valid QR. QR labels are not cached across profile changes;
  destinations remain restricted to deployment configuration. Delivery QR sheets include branding.
- Android Java packages now match `com.example.posplatform`. Actions, notifications, download
  folders and preference names are neutral. The existing two-slot native deployment selector
  keeps separate preferences and accepts configurable build labels. Client preference migration
  is removed from this independent application. No APK was installed.
- Browser-owned keys use a neutral product prefix. This pre-release change does not import old
  client/browser cart state. Login remains deployment-scoped; these keys do not provide tenancy.
- The standalone receipt simulation formatter accepts a shop name and uses THB by default,
  with an optional currency label for its existing offline sample generation.

## Database changes

Two additive migrations extend the 47 existing product migrations:

1. `20261212140000_add_shop_line_contact`: adds nullable `lineId`.
2. `20261212150000_neutralize_unconfigured_import_profile`: neutralizes the untouched bootstrap
   row inserted by an inherited migration. It requires the original name, equal creation/update
   timestamps, default preferences and every contact/profile field to remain unconfigured.
   Configured profiles are preserved and can be edited normally through Settings.

Both were applied only to the isolated local product development/test databases. The original
46 migration files and license are unchanged. No client database or infrastructure was accessed.

## Verification

Local verification on December 12, 2026:

| Check | Result |
| --- | --- |
| Backend regression suite | 88 passed, 0 failed/skipped |
| Frontend type checking and regression suite | 160 passed, 0 failed/skipped |
| Final focused profile/QR/database tests | 8 passed |
| Final focused printing tests | 49 passed |
| Native Android tests | 30 passed, 0 failed/skipped |
| Backend/frontend builds and final Android debug assembly | Passed |
| Local API/database/privacy/QR/Socket.IO smoke check | Passed |
| Original migrations/license/reference checkout and printer UUIDs | Preserved |
| Heuristic proposed-file/history scan and whitespace review | Passed |

The backend and frontend suites passed separately; focused tests were rerun for final QR and
receipt changes. Fixtures are fictional and clean up their own records/files. Configuration
tests reject duplicate/invalid shop entries and unsafe targets. Profile tests cover public-data
boundaries, queued snapshot ownership, migration preservation, XML escaping and embedded logos.
Printing tests exercise all five direct transports and preserve item-language behavior.

Manual UI and physical hardware results remain unverified. Use the ready Phase 4 section in
`MANUAL_ACCEPTANCE.md`; broad browser automation was left to the user as requested. Inherited
Gradle/plugin deprecation warnings remain nonblocking. The import checker is heuristic and
does not replace a dedicated secret scanner before publication.

## Remaining work

Dedicated fictional fixtures and simulated-payment labelling, private visitor deployments or
workspaces, reset/expiry/cleanup, deployment/provider selection and operational release checks
remain later milestones. Runtime Android enrollment and a final commercial application ID are
also pending. No billing, packages, hosting, production deployment, push or source-client changes
are part of Phase 4.

Intentional historical/compatibility exceptions are the unchanged inherited migration bytes,
the narrow bootstrap correction, provenance references, and the existing intermediary print
bridge's legacy app-name alias. Hardware protocol UUID values and font/license notices remain
unchanged. New deployments need configuration and shop-profile data, not customer source branches.
