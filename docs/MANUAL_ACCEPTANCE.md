# Manual acceptance checklist

Status: the product-only local environment is available through `LOCAL_DEVELOPMENT.md`.
The shop-profile checks below are ready; full feature acceptance awaits the remaining profile
rollout and dedicated fictional fixtures. Do not use client data,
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
- Edit receipt header/footer and inspect the profile preview. The new fields' full print-path
  rollout is Phase 4; this check verifies the saved profile and preview.
- Enter fictional guest Wi-Fi details and leave sharing off. Confirm they are absent on
  `http://127.0.0.1:5173/customer/more` and on table QR prints.
- Enable sharing, save, and reload the customer page/table preview. Confirm details appear.
  Turn sharing off again and confirm the admin still retains the details privately.
- Change public price visibility, then save a profile field; confirm visibility is preserved.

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
