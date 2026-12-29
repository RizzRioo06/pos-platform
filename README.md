# pos-platform

Configurable POS and shop management software for food service and general retail.

This is the independent commercial product repository. The application was imported from
the source commit recorded in [SOURCE_PROVENANCE.md](SOURCE_PROVENANCE.md), with fresh Git
history. Customer uploads, operational records, and deployment runbooks are excluded.

## Current status

Use [Phase 48 shop onboarding](docs/PHASE48_ONBOARDING.md) to choose a workflow,
check existing work after a change and plan the first test sale.
For installation and release validation, follow [Phase 47](docs/PHASE47_RELEASE.md).
The reviewed source at `515d379` includes all 68 migrations. Run
`npm run check:handover` on each Git candidate and `npm run check:migrations`
on the extracted copy. Use `npm run test:install` for a disposable first login
and workflow check. Manual acceptance is still pending.

[Phase 46 verification](docs/PHASE46_STABILIZATION.md) and the
[source review checklist](docs/PHASE46_SOURCE_CHECKLIST.md) document the earlier
packaging issue and the files required for handover.

[Phase 45 handover](docs/PHASE45_HANDOVER.md) includes a first-login command for
a new local development shop. It leaves existing staff accounts untouched.
[Phase 44 staff navigation](docs/PHASE44_ADMIN_NAVIGATION.md) covers workflow
shortcuts, mobile access and recovery after dashboard or reminder failures.

[Phase 43 business operations](docs/PHASE43_BUSINESS_OPERATIONS.md) checks a shared
shift across table service, retail and mixed sales. It covers protected bills and
inventory, split refunds, return updates across registers and closing totals.
The [remaining manual checks](docs/PHASE43_BUSINESS_OPERATIONS.md#manual-checks-still-pending)
include phone QR scans, two registers and physical printing. No new migration is required.

[Phase 42 shop setup](docs/PHASE42_SHOP_SETUP.md) adds an administrator
checklist under **Settings → Shop setup** for the saved shop profile,
workflow, payment choices, catalog and dining tables when enabled.
It requires no new migration.

[Phase 41 workflow and package audit](docs/PHASE41_WORKFLOW_AUDIT.md) covers
catalog visibility, linked choices, refunds and exchanges, staff permissions,
clean installation and upgrades. The checklist includes the remaining manual
and printer checks. No new database migration is required.

[Phase 40 operational recovery](docs/PHASE40_OPERATIONAL_RECOVERY.md) covers
lost checkout responses, reconnecting registers, reused tables and printer
ownership. Update the API before refreshing staff clients. No new migration
or configuration is required.

[Phase 39 checkout performance](docs/PHASE39_CHECKOUT_PERFORMANCE.md) covers
batched option validation, tracked stock movements and staff order search.
It includes local measurements and a short device checklist. No new migration
or configuration is required.

[Phase 38 staff workflows](docs/PHASE38_WORKFLOW_CONSISTENCY.md) covers adding
configured items to existing bills and finding unpaid orders across shop days.
Update the API first so it validates and prices the new option fields before
staff clients start sending them. No new migration is required.

[Phase 37 order reliability](docs/PHASE37_ORDER_RELIABILITY.md) covers bill
grouping, shop dates, order numbering and performance checks. Update the API
before refreshing web clients. No new migration is needed for this phase.
See the [original audit](docs/PHASE37A_CODEBASE_HEALTH.md). Run
`npm run audit:health` after installing frontend dependencies for a read-only
TypeScript inventory.

[Phase 36 workflow suggestions](docs/PHASE36_WORKFLOWS.md) add restaurant,
café, retail and mixed drafts, a stocked-item default, staff shortcuts and
one saved revision for recovery. Apply the ordering suggestions migration
and regenerate Prisma before starting the updated API, then refresh clients.
See the [original audit](docs/PHASE36A_PRESET_AUDIT.md) for the six findings.

Start with the [Phase 35 upgrade and handover checklist](docs/PHASE35_READINESS.md).
Phases 33B–33H address the [shared workflow audit](docs/PHASE33A_WORKFLOW_AUDIT.md)
with [table, counter and mixed-shop settings](docs/PHASE33_WORKFLOWS.md).
Apply the workflow migration and regenerate Prisma before restarting the API.
Then update web and Android clients. Existing shops keep table service enabled.

Phase 34 improves [inventory reliability, request privacy and recovery testing](docs/PHASE34_RELIABILITY.md).
The local restore drill uses only a dedicated test schema and fictional records.

Phase 32 adds [historical kitchen costs and profit comparisons](docs/PHASE32_COST_HISTORY.md)
to **Reports → Business insights**. Apply the new database migration and
regenerate the Prisma client before starting the updated API, then update clients.
Old orders retain their original data.

Phase 31 adds [profitability and cost analysis](docs/PHASE31_PROFITABILITY.md)
under **Reports → Business insights**. Review merchandise margins, current
recipe estimates, supplier price changes and expenses. The same details
are in the CSV export. Update the API before clients. No migration is needed.

Phase 30 adds [demand forecasts and supplier performance](docs/PHASE30_FORECASTING.md)
in **Product stock → Planning**. Compare days of stock with delivery time,
review suggested purchases and compare two 30-day purchasing periods.
Update the API first. No migration is required.

Phase 29 adds [stock planning and replenishment](docs/PHASE29_REPLENISHMENT.md).
Open **Product stock → Planning** to review shortages, slow sales, incoming
deliveries and stock value. Prepare a purchase order for one supplier at a
time. Update the API first. No migration is needed.

Phase 28 adds [barcodes and product labels](docs/PHASE28_PRODUCT_LABELS.md)
to the admin catalog. Select items to print existing codes or review generated
ones. Update the API, frontend dependencies and Android app. No migration is
needed.

Phase 27 adds [product photos and bulk editing](docs/PHASE27_CATALOG_BULK.md)
to the existing admin catalog. Select items to preview changes, match photos
by SKU or archive products. Use More filters to find and restore archived
items. Update the API first. No migration is needed.

Phase 26 adds [catalog CSV import and export](docs/PHASE26_CATALOG_CSV.md)
in the admin menu or product catalog. Preview new items and opening stock
before saving, or download a catalog or inventory snapshot. Update the API
before the web client. No migration is needed.

Phase 25 adds [customer retention and loyalty reporting](docs/PHASE25_CUSTOMER_INSIGHTS.md)
to Business insights and its CSV export. Update the API before the web client.
This phase uses the existing customer and loyalty tables.

Phase 24 adds [optional customer loyalty and rewards](docs/PHASE24_LOYALTY.md).
Apply the additive migration and configure the program under Business → Customers.
Loyalty starts off for each shop.

Phase 23 adds [customer profiles and purchase history](docs/PHASE23_CUSTOMERS.md).
Apply the additive migration before using the admin directory.

Phase 22 adds [split payments](docs/PHASE22_SPLIT_PAYMENTS.md) by amount,
person or item. Apply the additive migration and update the Android print
worker before using share receipts.

Phase 21 adds [admin discounts and scheduled promotions](docs/PHASE21_DISCOUNTS.md)
to the payment dialog. Apply the additive migration and update the Android
worker before using discounts on printed receipts.

Phase 20 adds [payment and refund receipts, print history and recovery](docs/PHASE20_RECEIPTS.md)
to paid orders. Update the Android worker to print refund slips.

Phase 19 adds [admin payment review](docs/PHASE19_PAYMENT_REVIEW.md) inside Orders.
In the local Stripe Sandbox, admins can find unresolved checkouts and reconcile
missed payment or refund notifications without starting a new transaction.

Phase 18 adds optional [Stripe Sandbox Checkout](docs/PHASE18_STRIPE_SANDBOX.md)
for individual restaurant orders in the isolated local demo. It is disabled by
default. Apply the additive Stripe migration before starting this API version,
including when payments are disabled. Existing staff settlement remains available.

Phases 14–17 add [business reports](docs/PHASE14_REPORTS.md),
[cash shifts and reconciliation](docs/PHASE15_CASH_SHIFTS.md),
[staff activity](docs/PHASE16_STAFF.md) and [manual order recovery](docs/PHASE17_RECOVERY.md).
Apply the cash shift migration before upgrading the API, then update the web client.
See the [combined acceptance run](docs/MANUAL_ACCEPTANCE.md#phases-1417).

Phase 13 improves [cashier entry, cart editing and payment confirmation](docs/PHASE13_CASHIER.md).

Phase 12 adds [stocked product setup and faster variant entry](docs/PHASE9D_CATALOG.md#phase-12--stocked-products-and-variants)
to both admin catalog views.

Phase 11 adds [shop identity, staff dark mode and image handling](docs/PHASE11_BRANDING.md).
The [manual checklist](docs/PHASE11_BRANDING.md#manual-checks) covers web, Android and printers.

Phase 10 covers [package maintenance and audit findings](docs/PHASE10_MAINTENANCE.md).
Use `npm run audit:product` for a read-only source check. Update the API before
the web client for the new ingredient summary used in PDF exports.

Phase 9F adds [product stocktakes and movement history](docs/PHASE9D_CATALOG.md#phase-9f--product-stock),
damage and loss adjustments, and reorder suggestions that account for outstanding deliveries.

Phase 9E adds [suppliers and product receiving](docs/PHASE9D_CATALOG.md#phase-9e--receiving-product-stock),
partial purchase deliveries and estimated retail costs in Reports. See the
[combined manual checklist](docs/PHASE9D_CATALOG.md#local-acceptance-checks) before a pilot.

Phase 9D adds fictional demo catalogs, item-level kitchen routing, variant stock,
barcode entry and paid retail adjustments. Read [setup, limitations and manual checks](docs/PHASE9D_CATALOG.md)
before a retail pilot. Normal account setup leaves the catalog empty.

Phase 9C adds General shop, Food & drink and Retail storefront styles, an editable
homepage preview and grouped admin navigation. See [branding and admin checks](docs/PHASE9C_BRANDING.md).

Phase 9B adds editable table-service and counter-service presets in Admin → Settings.
See [product defaults, upgrade notes and acceptance checks](docs/PHASE9B_PRODUCT_DEFAULTS.md).

Phase 9A adds payment IDs, protected bill edits, server-generated receipt data and
payment-date sales reporting. See [checkout validation and upgrade notes](docs/PHASE9A_CHECKOUT.md).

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
- Each shop chooses its [payment workflow](docs/PAYMENT_BACKLOG.md). Restaurant, retail and service checkout needs differ.
- Start with separate shop deployments and databases.
- Keep product identity, shop settings, deployment configuration, and demo fixtures separate.
- Preserve existing feature access; billing and package restrictions are out of scope.
- The original client repository and all client infrastructure remain unchanged.

The source [MIT license](LICENSE) and bundled font notices are retained.
