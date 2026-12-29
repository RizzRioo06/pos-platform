# Manual acceptance checklist

Status: the product-only local environment is available through `LOCAL_DEVELOPMENT.md`.
The dedicated local demo now supplies fictional fixtures for the workflow checks below.
Start it using `DEMO_LOCAL.md`. Automated API tests pass; manual UI/hardware results are pending. Do not use client data,
domains, Android installs, printer destinations, or databases.

The user will perform UI end-to-end and physical hardware checks to keep AI usage focused.
Record pass/fail, the product commit, device/browser, and a short reproduction for failures.
Use fictional records in any screenshots or exported files.

## Phase 48 onboarding

Run the [first-use and workflow change checks](PHASE48_ONBOARDING.md#manual-checks-pending)
with fictional data. Include a second register and a test printer. Leave any
checks that need unavailable equipment marked pending.

## Phase 47 release sign-off

Use the [prioritized run sheet](PHASE47_RELEASE.md#manual-sign-off) to record
the exact candidate, environment, device details and remaining manual results.

## Phase 44 and handover

Run the [staff navigation checks](PHASE44_ADMIN_NAVIGATION.md#manual-acceptance-pending)
and [operator handover](PHASE45_HANDOVER.md#operator-handover) with a fictional shop.
Record failures separately from the automated checks.

## Phase 43

Follow the [business day checklist](PHASE43_BUSINESS_OPERATIONS.md#manual-checks-still-pending)
for table QR codes, split refunds, retail returns on two registers, Android printing
and a balanced drawer. It includes expected amounts and stock counts for comparison.

## Phase 42

Use the [shop setup checks](PHASE42_SHOP_SETUP.md#manual-checks) for onboarding,
permissions, catalog availability, workflow changes and device handover.

## Phases 33–35

Start with the [Phase 35 hands-on checklist](PHASE35_MANUAL.md).
The sections below are extended checks for features in individual milestones.

## Phase 22

Use the [split payment checks](PHASE22_SPLIT_PAYMENTS.md#manual-checks)
for interrupted bills, item and equal shares, Stripe Sandbox balances,
partial refunds and the Android receipt worker.

## Phase 21

Use the [discount checks](PHASE21_DISCOUNTS.md#manual-checks) to verify
admin controls, customer totals, Stripe Sandbox, reports and printed savings.

## Phase 20

Use the [receipt checks](PHASE20_RECEIPTS.md#manual-checks) to verify grouped
payments, duplicate requests, refund receipts and printer failure recovery.

## Phase 19

Follow the [payment review checks](PHASE19_PAYMENT_REVIEW.md#manual-acceptance)
in the isolated Stripe Sandbox. Verify a retry, a missed refund update and waiter access.

## Phase 18

Use the [Stripe Sandbox setup and acceptance checklist](PHASE18_STRIPE_SANDBOX.md#acceptance-checklist)
with the isolated local demo only. Verify card receipt labels on a nonproduction
Android device or printer and compare the original order and subsequent refund in Reports.

## Phases 14–17

Use the isolated local demo with its current migrations. Use simulated payments only.

1. Sign in as admin in two windows. Open [Cash drawer](http://localhost:5175/admin/cash-shifts)
   with 100 in one window. Refresh the other window and start a closing count.
2. In the first window, settle a grouped bill of 85 in cash with 100 tendered. Record
   a separate simulated PromptPay payment of 30. Verify the stale count cannot close
   the drawer in the other window. Refresh and check for 185 expected cash.
3. Record 5 in and 10 out, then count 179. Expect 180 in the drawer and a shortage of 1.
   Close and follow the shift event in **Staff activity**. Verify its amounts and staff
   names and confirm a waiter cannot access either admin page.
4. In Reports, compare the shop day with the preceding day and download the CSV.
   Verify the two payments add 115 to gross sales. The float and manual movements
   should have no effect on sales. Check the missing-cost indication for unpriced stock.
5. Follow the [lost-response test](PHASE17_RECOVERY.md) on a fictional manual order.
   Confirm one order and one stock deduction after retry. On Android repeat with a
   keyboard scanner. Check one kitchen ticket for prepared items and one payment
   receipt with the correct total and change on a dedicated test printer.

## Shop-profile check ready now

Start the API and website using the local guide and sign in as the local administrator at
`http://localhost:5173/admin/settings`. The guide includes initial local administrator setup
if the new database has no account yet. Keep generated credentials private.
Create a fictional table if needed for the QR preview checks.

- Change a fictional shop name/contact, upload a small PNG/JPEG/WebP logo, save and reload.
- Change a field and discard it; verify the saved value returns.
- Edit receipt header/footer and inspect the profile preview, then follow the branding checks below.
- Enter fictional guest Wi-Fi details and leave sharing off. Confirm they are absent on
  `http://127.0.0.1:5173/customer/more` and on table QR prints.
- Enable sharing, save, and reload the customer page/table preview. Confirm details appear.
  Turn sharing off again and confirm the admin still retains the details privately.
- Change public price visibility, then save a profile field; confirm visibility is preserved.

## Phase 4 branding checks ready now

- Use two fictional profiles in turn, for example Maple Cafe and Juniper Tea. Save/reload
  the name, logo, address, contact details, tax ID, receipt messages and optional LINE ID.
- Reload the public homepage, menu, legal drafts, ordering and shop-information pages.
  Check the correct name/logo/contacts and browser title; blank contacts must not link to
  fake phone numbers or placeholder websites. Legal drafts remain visibly unfinished.
- Create a fictional table and open/download its QR. Check escaped names, the embedded
  uploaded logo and the configured local ordering destination. Preview the delivery QR sheet too.
- With fictional orders, preview payment receipts and unpaid delivery slips at 58/80mm.
  Check contact/tax/header/footer, totals, long text and English/Myanmar item-language choices.
  Change the profile and confirm a queued Android receipt retains its original profile snapshot.
- On compatible Bluetooth/USB/network hardware, verify the text and Unicode raster paths.
  Bitmap shop logos are currently supported in browser receipts and QR sheets, not raw thermal
  receipts. Check the intermediary print app separately, including Unicode/font support.
- On the independent product APK, verify the neutral name/notification/download folder and
  existing shop selector; check separate printer preferences and no duplicated kitchen jobs.
- Local QR links require the LAN setup in the local guide before scanning from a phone.
  Keep browser popups enabled for previews. Do not use client infrastructure or client records.

## Phase 5 demo checks ready now

- Start the dedicated demo API and website with the demo guide. Check the persistent local
  demo notice on public pages, customer ordering, login, admin and waiter views, including mobile.
- Use each public login shown on the demo login page. Confirm normal role boundaries still apply.
- Inspect all five categories, 15 menu items, required/default and linked modifiers, add-ons,
  daily specials, stock-tracked dishes, eight local photos and neutral image placeholders.
- Inspect 15 ingredients, 51 recipe lines, FIFO restocks/use/waste, a low-stock ingredient,
  staff consumption, operating expenses and the fictional order/report history.
- Place dine-in, takeaway and delivery orders; try modifiers, add-ons, notes, stock, payment
  review/repeated clicks and live updates using the existing workflow checks below.
- Verify cash/PromptPay buttons explicitly say simulation, saved payment notes keep the marker,
  and payment/slip/kitchen prints and every exported report page identify demo data.
- Change shop receipt messages and ensure the immutable demo print label remains.
- Test 58/80mm browser previews first. Hardware remains opt-in; default demo printing does not
  automatically send tickets to a device. Use fictional details for uploads and orders.
- Stop the demo API/web and Android print service. Add/change a fictional record and upload,
  then run the confirmed CLI reset. Restart/reload and confirm clean fixtures, cleared login/cart
  state and no old print jobs. A reset attempt while the API is running must refuse.
- Keep any unrelated browser-storage key and confirm demo reset does not remove it.
- For Android, follow the optional USB-forwarded demo guide and install only the `.demo` APK.
  Verify its separate app identity/preferences/download folder and physical transports manually.

## Browser workflow

### Phase 7 shared UI first milestone

- Reload the local demo. For visitor workspaces, restart the launcher after `visitors:build`;
  restarting ends its temporary workspaces. Follow `VISITOR_WORKSPACES.md` for startup.
- Check login field labels, password visibility, remember-device checkbox and sign-in behavior.
  Check keyboard focus, browser/password-manager autofill, narrow screens and Myanmar text.
- In Settings, edit/save/discard the shop profile; upload/remove a fictional logo, edit receipt
  messages and toggle guest Wi-Fi controls. Confirm pending actions/fields are disabled.
- Open a destructive confirmation. Verify Cancel initially receives focus, Tab stays in the
  dialog, Escape cancels when idle, focus returns to the opener and pending actions cannot close.
- Review a payment: cash amount/change, receipt checkbox, PromptPay and stale-bill refresh.
  Confirm busy actions cannot repeat, demo labels remain visible and existing receipt output agrees.
- On mobile/Android, check the keyboard and long dialog content scroll without hiding actions.
  Check the demo banner does not cover dialogs and the page behind a modal stays inactive.
- Spot-check legacy admin/customer screens after the global font-layer correction: small button
  labels, status badges, loading/empty states, existing colours and reduced-motion behavior.
  Native hardware and full workflow acceptance remain manual.

### Existing workflow regression

- Sign in as admin and waiter separately; check role access and logout.
- Change shop information and verify public pages, QR labels, and receipts agree.
- Browse public menu and featured dishes; switch configured locations and languages.
- Scan a table QR; create a dine-in order with add-ons, modifiers, notes, and tracked stock.
- Create takeaway and delivery orders; check contact/address, fees, and order history.
- Add a manual item; exercise cancellation, fulfilment, grouped payment review,
  simulated cash/change and PromptPay confirmation, including a repeated click.
- Use a second browser/device to confirm live order/payment/menu updates and reconnect.
- Edit categories, menu items, daily specials, customizations, and table availability.
- Restock inventory, inspect FIFO usage, waste, recipes, linked expense corrections,
  staff consumption, dashboard totals, reports, and PDF export.

## Printing and Android

- Preview payment receipts, kitchen tickets, grouped tickets, and delivery slips at 58/80mm.
- Check available language output, long names, modifiers, notes, totals, and simulation labels.
- Check kitchen auto-print, retries, reprints, and reconnect without duplicate tickets.
- On available compatible hardware, check Bluetooth, USB, network, and intermediary-app paths.
- On the independent product Android app, check enrollment, profile switching, background
  printing, permissions, PDF downloads, and printer preferences isolated by profile.

## Phase 6 private visitor workspaces ready locally

Start the launcher using `VISITOR_WORKSPACES.md`. The default capacity is two. These are local
browser sessions; use the separate Phase 5 demo APK for native hardware tests.

- Create two workspaces from separate launcher tabs/browser profiles. Check each opens its
  private origin, shows the demo notice, expiry estimate, Staff login and Customer view links.
- Sign in with both roles shown on the login page. Exercise the existing workflows above.
- Change A's shop name/menu/inventory, place an order and upload a fictional logo. Confirm B
  keeps its original settings, reports, uploads, orders and print queue; check live updates.
- Open A's plain URL without its cookie in another browser. Confirm it cannot access the app,
  menus, uploads or APIs. Its one-use entry link must not work a second time. Do not share it.
- Reset A from its banner after confirmation. Check fresh fixtures, cleared login/cart state,
  lost custom uploads and no old print jobs; B must remain signed in with its own changes.
- End A and create another workspace; verify capacity is freed. Trying a third while both
  slots are in use must show a retry message rather than sharing an existing workspace.
- Leave a workspace without pointer/key interaction until idle expiry; runtime polling and
  live socket messages must not keep it alive. Reload and verify no orders, uploads, reports
  or print actions remain accessible. Repeat with a short locally configured hard deadline;
  continued interaction/reset must not extend it. Stop/restart the manager when changing limits.
- Stop the manager with Ctrl-C, restart and confirm previous workspace URLs are unavailable.
  Do not delete journal files or alter ownership markers during manual UI tests.
- Check mobile banner spacing, reset confirmation/error messages, 58/80mm previews and PDF
  labels/fonts. Compatible browser hardware paths remain manual and opt-in. Loopback/private
  URLs need the owner browser session; they are not public phone-scanning destinations.

## Hosted shared demo trial

Use [HOSTING_READY.md](HOSTING_READY.md) for operator setup and exact maintenance commands.
On the hosted release, check the access gate in a fresh browser, staff/customer routes,
fictional order/inventory/payment/report flows, live updates, and a fictional logo upload.
Then perform a demo-only backup, reset and restore; check stale staff logins/cart references,
restored data/uploads, HTTPS and QR destinations. Confirm production health before/after.
Inspect print/PDF DEMO labels; use only an explicitly selected nonproduction printer.
The existing local debug Android demo remains local-only. No physical printing is automatic.

### Image-update check

After deploying this release, upload a fictional PNG/JPEG logo or menu photo and confirm it
loads. An image larger than 5 MiB must show an error, after which normal POS actions must still
work. Keep existing DEMO print-preview checks; send a ticket only to an explicitly selected
nonproduction printer/Android test device.

## Kitchen service screen trial

Use the focused two-tab, cancellation, reconnect, mode-switch and printer/Android checks in
[KITCHEN_SERVICE_SCREEN.md](KITCHEN_SERVICE_SCREEN.md). The feature is introduced in the
fictional local demo first; physical hardware and public rollout are not claimed.
