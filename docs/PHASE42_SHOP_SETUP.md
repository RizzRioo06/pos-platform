# Phase 42 · Shop setup

Administrators can open **Dashboard → Check shop setup** or **Settings → Shop setup**.
The direct path is `/admin/settings?section=setup`. Opening Settings normally still shows Ordering.

## Configure a shop

1. **Shop profile.** Replace the default name. Check the address, contact details and receipt text with the operator. Branding remains optional.
2. **Ordering.** Start with a [workflow suggestion](PHASE36_WORKFLOWS.md) or customize the saved values. Review staff payment methods, hours, time zone, fees and receipt preference. Save defaults. Changing the theme has no effect on these choices.
3. **Catalog.** Create a category, then add items or use the existing CSV import. Review prices and stock. Give each merchandise variant a SKU and enable tracking before the first sale if staff will handle retail returns.
4. **Operations.** For dine-in, create the dining tables and check the QR codes. For automatic preparation, select printing or the kitchen screen. Confirm staff access and any devices the shop uses.
5. Return to **Shop setup** after saving. Use **Check again** for changes made elsewhere or after a schedule change. The displayed time is local to the shop. A failed refresh clears the previous result.

## Reading the checklist

| Check | Passing condition |
| --- | --- |
| Shop name | A nonblank name different from the product default |
| Workflow and hours | Valid ordering settings and a compatible default order type |
| Staff payments | At least one enabled register method, cash or PromptPay |
| Catalog | At least one item with a positive price that passes today's visibility, availability, stock and required choice checks |
| Table ordering, when enabled | At least one dining table on automatic hours or manually open. Delivery links do not count |

A matching workflow name describes the current four suggestion fields. Other combinations appear as **Custom**. Existing defaults can pass without being edited. A passing score does not confirm that the operator has reviewed every fee or tested payment processing.

The catalog total includes active items in active categories. Items outside today's schedule count toward the total. Archived products are excluded. Active items under archived categories appear in a separate note. The stock, availability, price and required choice checks each count an item at its first issue. A merchandise item without tracking or a SKU can sell but has limited return support. See the [visibility and returns rules](PHASE41_WORKFLOW_AUDIT.md).

The guide is advisory. Opening it cannot change access, create records, send a print job or settle a payment. Device and staff checks remain manual. Disabling table ordering or automatic preparation removes the corresponding setup tasks. [Review existing work](PHASE48_ONBOARDING.md#changing-an-existing-shop) still shows unfinished orders or kitchen work when those shortcuts are off.

## Implementation and verification

`GET /api/v1/settings/setup` requires an authenticated administrator and returns a non-cacheable summary. The [service](../backend_pos/src/services/shopSetup.service.ts) reads the stored profile name, effective ordering preferences, table counts, kitchen mode and catalog in one consistent database snapshot. It uses the shop weekday and time zone, and returns up to three names for blocked required choices. It excludes login details, Wi-Fi credentials, tax IDs and previous settings. The [checklist](../frontend_pos/src/features/admin/lib/shopSetup.ts) uses the existing editors. No new migration, environment variable, dependency, seed or completion flag is needed. Keep a separate installation and database per shop.

Local verification passed 249 backend, 330 frontend and 37 offline Android unit tests. Both TypeScript checks, lint, the local demo web build and product audit passed. See the [API tests](../backend_pos/tests/api/shopSetup.test.ts) and [settings tests](../frontend_pos/tests/showcaseSettings.test.mjs).

## Manual checks

Use fictional records in an isolated installation and restore the starting settings afterward.

1. **Admin and waiter.** On a phone and desktop, open the dashboard link as admin. Follow the first suggestion, save and return. Confirm the result updates. Sign in as a waiter and verify the guide is unavailable.
2. **Retail.** Save Retail with one stocked variant. Confirm there are four checks and no table or kitchen tasks. Sell out the last unit in the test shop, refresh and check the stock guidance. Restock and refresh again.
3. **Restaurant and café.** Confirm a delivery code alone cannot pass the dining table check. Scan a real test table QR and verify the exact table. Change to Counter café and confirm the table check disappears while kitchen guidance remains.
4. **Mixed and hardware.** On a test Android device, order a drink and a stocked product. Verify one preparation ticket or screen entry for the drink only. If receipts are used, print one and verify both lines, shop name and total.
5. **Recovery.** Disconnect the test browser, select **Check again**, and confirm the old score disappears. Reconnect and retry. Confirm the saved settings and stock are unchanged.
