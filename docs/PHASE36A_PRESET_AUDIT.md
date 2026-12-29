# Phase 36A · Industry preset audit

> Historical findings. See [Phases 36B–36F](PHASE36_WORKFLOWS.md) for
> the implemented settings, migration and remaining device checks.

**Decision for 36B.** Reuse the two existing service presets and the versioned
ordering form. Offer industry suggestions as editable drafts. A shop can sell
shoes and watches with the same counter workflow. A café can take counter
orders and still need a kitchen. Selecting a name alone cannot determine what
to print, which products are returnable or how to settle a bill.

This is an audit with regression tests. No runtime, schema, demo data or
deployment changes are part of 36A. [Phase 35 manual acceptance](PHASE35_MANUAL.md)
remains open.

## What already exists

| Responsibility | Current source of truth | Boundary to preserve |
| --- | --- | --- |
| Public identity, color, logo and catalog words | [Shop profile](../backend_pos/src/services/settings.service.ts) and [presentation dictionary](../frontend_pos/src/shared/presentation.ts) | SHOP, FOOD and RETAIL control presentation. General shop is the empty profile default. The [earlier migration](../backend_pos/prisma/migrations/20261227000300_shop_presentation/migration.sql) assigned FOOD to some existing profiles. That value cannot establish a shop's workflow. |
| Ordering | [Server defaults](../backend_pos/src/config/shopDefaults.ts), [service](../backend_pos/src/services/orderingDefaults.service.ts) and [form](../frontend_pos/src/features/admin/components/OrderingDefaultsCard.tsx) | The fallback is table service. Staff can read ordering settings. Only admins can save them. The saved values and version survive reload. The selected preset name is not stored. |
| Kitchen and tables | [Order service](../backend_pos/src/services/order.service.ts), [kitchen mode](../backend_pos/src/services/kitchen.service.ts) and [table service](../backend_pos/src/services/table.service.ts) | Each order retains its routing decision. Screen versus paper has its own version and outstanding-work checks. Table UUIDs and delivery links have separate purposes. A preset must never generate, rename or repurpose tables. |
| Catalog and stock | [Item editor](../frontend_pos/src/features/admin/catalogEditor.ts), [catalog inputs](../frontend_pos/src/features/admin/catalog.ts) and [retail returns](../backend_pos/src/services/retailReturn.service.ts) | Stock, SKU, barcode, variants, preparation and packaging belong to individual products. Scheduled availability belongs to categories and daily assignments. |
| Settlement and printing | [Payment routes](../backend_pos/src/routes/payment.routes.ts), [checkout rules](../backend_pos/src/services/orderingDefaults.service.ts) and [device preferences](../frontend_pos/src/utils/printerSettings.ts) | Staff cash and PromptPay, provider eligibility, split collection, receipt history and device transport are separate. The receipt default only preselects printing. Retain cashier settlement for multi-order bills. |
| Deployment and demo | [Deployment validation](../backend_pos/src/config/deployment.ts) and [sample catalogs](../backend_pos/prisma/demo/samples.ts) | Time zone, origins, Stripe test credentials and infrastructure stay deployment-specific. Demo pack imports add fictional products. Keep imports and fresh demo setup separate from editing an operating shop. |

## Gaps and priorities

1. **High · 36B and 36E — Existing choices can be overwritten.** The two
   current preset buttons replace all ten ordering draft fields, including
   hours, both fees and accepted tenders. Both enable cash and PromptPay.
   An admin can discard the draft, but saving it can reopen a disabled tender.
   For example, a cash-only shop open 20:00–02:00 should keep those choices
   when trying a counter layout. Keep the current full-reset buttons available
   and clearly distinguish any new partial suggestion.
2. **High · 36B — New item defaults can misclassify merchandise.**
   [New catalog forms](../frontend_pos/src/features/admin/catalogEditor.ts)
   start with preparation enabled and stock tracking off. The stocked-product
   shortcut changes both. Counter service suppresses automatic tickets but
   does not choose that shortcut. A quiet printer alone cannot verify that
   costing or return eligibility is correct. Offer an explicit stocked-item
   starting point for merchandise. Never rewrite saved items or infer product
   type from disabled tickets.
3. **High · 36D — Ingredient notifications ignore staff permissions.**
   [Navbar](../frontend_pos/src/features/admin/layout/Navbar.tsx) requests
   ingredient reminders on mount for both roles, with a link to inventory.
   [The route](../backend_pos/src/routes/inventory.routes.ts) requires admin.
   In the isolated API check, a waiter received 403 and an admin received 200.
   Suppress the request and action for unauthorized roles. Keep the server
   guard. The [dashboard](../frontend_pos/src/features/admin/pages/DashboardPage.tsx)
   already distinguishes products from ingredients.
4. **Medium · 36C and 36D — Branding influences staff tools.**
   [Sidebar](../frontend_pos/src/features/admin/layout/Sidebar.tsx) promotes
   Kitchen and Tables together for FOOD. [Settings](../frontend_pos/src/features/admin/pages/SettingsPage.tsx)
   also groups kitchen controls by style. A retail-branded café may run a
   kitchen without tables. Rank each tool independently using saved workflow
   choices. Keep permitted tools reachable, including earlier open work.
   Preserve [route guards](../frontend_pos/src/app/App.tsx) and role checks.
5. **Medium · 36C — Vocabulary covers only part of the register.**
   [Catalog terms](../frontend_pos/src/features/admin/layout/shopBrand.ts)
   already supply Menu, Products and Catalog. Staff still see “New Order”,
   “Takeaway Orders” and “Takeaway Info” across [entry](../frontend_pos/src/features/admin/pages/ManualOrderPage.tsx),
   [orders](../frontend_pos/src/features/admin/pages/OrdersPage.tsx) and
   [details](../frontend_pos/src/features/admin/pages/OrderDetailPage.tsx).
   Counter and food pickup share TAKEAWAY. Use neutral wording where ambiguous.
   Keep stored enums, routes, printed history and Android plugin IDs stable.
6. **Medium · 36E — Discard works before save only.**
   [Ordering audit events](../backend_pos/src/services/auditLog.service.ts)
   record field names and version, with no prior values for restoring a save.
   Show a field-by-field preview. If post-save undo is required, retain only
   the prior ordering values and use a fresh version-checked save. Do not
   promise durable recovery from the current activity log.

## Proposed suggestions for 36B

These are starting choices for review. Preserve current hours, fees, staff
tenders and receipt preference unless the admin separately selects changes.

| Suggested use | Staff starting type | Table orders | Automatic kitchen | New item guidance |
| --- | --- | --- | --- | --- |
| Table restaurant | DINE_IN | On | On | Prepared or stocked per item |
| Counter café | TAKEAWAY | Off | On | Prepared, with stocked goods available |
| Shoes, watches or general retail | TAKEAWAY | Off | Off | Stocked product, variant fields as needed |
| Mixed café and retail | TAKEAWAY | On | On | Choose for each item |
| Custom | Keep current | Keep current | Keep current | Keep current |

**Implementation boundary.** Keep the staff GET and admin PATCH at
`/api/v1/settings/ordering`. Preserve `presets.tableService` and
`presets.counterService` for existing clients. The [web type](../frontend_pos/src/api/settingsApi.ts)
and buttons currently enumerate those two keys. Expose new suggestions
separately as optional data, merge only intended draft fields, and submit
the normal validated settings with the loaded version. A preview or discard
must cause no write. Preserve concurrent-save rejection, at least one staff
tender and the guard on payment-method changes during an open split.

No new database column is needed for draft suggestions. A persistent staff
catalog preference or cross-device undo would require a separate storage
decision. Do not guess either from a public style or introduce feature gates.

## Evidence and next checks

- [Shop settings API tests](../backend_pos/tests/api/shopSettings.test.ts)
  round-trip three styles × table, counter and mixed settings. The mixed case
  includes overnight hours, a custom delivery fee and cash-only collection.
  Each style change preserves operating values and version. Each workflow
  save preserves the public profile.
- [Sidebar tests](../frontend_pos/tests/shopProfile.test.mjs) cover three
  styles × two roles × expanded and collapsed navigation. They check catalog
  wording, unique paths and consistent links within each role. These are
  component tests. The separate waiter API check above verified the permission
  boundary.
- [Existing workflow tests](../backend_pos/tests/api/workflowBoundaries.test.ts)
  cover mixed bills, receipts, stock, returns and changes with open work.
  [Editor tests](../frontend_pos/tests/catalogEditor.test.mjs) cover the
  stocked-product shortcut. [Ordering tests](../frontend_pos/tests/showcaseSettings.test.mjs)
  cover draft discard and stale saves.
- Before accepting 36B, test a counter café with tickets on, an unchanged
  cash-only overnight schedule, a mixed basket with separate cost handling,
  and discard with unsaved custom edits. Verify existing clients still receive
  both legacy presets. Leave kitchen mode, Stripe, devices and catalog data
  untouched when applying a suggestion.
