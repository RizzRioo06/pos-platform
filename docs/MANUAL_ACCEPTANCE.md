# Manual acceptance checklist

Status: the product-only local environment is available through `LOCAL_DEVELOPMENT.md`.
The shop-profile and branding checks below are ready; full feature acceptance awaits
dedicated fictional fixtures. Do not use client data,
domains, Android installs, printer destinations, or databases.

The user will perform UI end-to-end and physical hardware checks to keep AI usage focused.
Record pass/fail, the product commit, device/browser, and a short reproduction for failures.
Use fictional records in any screenshots or exported files.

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

## Browser workflow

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

## Visitor workspaces (after implementation)

- Open two private workspaces and confirm changes, settings, orders, uploads, and print
  jobs never appear in the other workspace.
- Reset one workspace; verify complete fixture restoration and that the other is unaffected.
- Check expiry notice, invalidated old URLs/tokens, and eventual data/file cleanup.
