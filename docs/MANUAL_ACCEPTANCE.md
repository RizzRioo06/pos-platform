# Manual acceptance checklist

Status: the product-only local environment is available through `LOCAL_DEVELOPMENT.md`.
Full feature acceptance awaits configurable shop settings and dedicated fictional fixtures.
Use the local startup guide for a basic loading/login check first. Do not use client data,
domains, Android installs, printer destinations, or databases.

The user will perform UI end-to-end and physical hardware checks to keep AI usage focused.
Record pass/fail, the product commit, device/browser, and a short reproduction for failures.
Use fictional records in any screenshots or exported files.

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
