# Phase 13 · Cashier checkout

Open [New order in the local demo](http://localhost:5175/admin/manual-order) as a staff
member with order access. Use the [fictional demo catalog](PHASE9D_CATALOG.md#demo-catalog-choices).

## Taking an order

- Focus search and scan an exact SKU or barcode followed by Enter. Leading zeros
  matter. Scans check the full set of available products even when a category
  filter is active. Product codes identify groups and do not select a variant.
- Tap a retail product without options to add a unit. Repeated scans or taps
  combine plain units. An item with a note or selected extras stays separate.
  Prepared items still open their options when tapped.
- Use **Edit** on a cart line to type a quantity, add a note or revise choices.
  Closing the dialog discards edits. Stock checks include other lines for the
  same item. Remaining units reflect the loaded catalog and this draft. The server
  checks live availability on submission.
- On narrow screens, **View order** jumps to the cart and **Find items** returns
  to search. A wider workspace keeps the order alongside the products.
- **Create order** locks the draft while the request is pending. After a lost
  response, use [the recovery screen](PHASE17_RECOVERY.md) to retry the same
  request. Check Orders before rebuilding a sale with an uncertain outcome.

## Taking payment

Order creation and payment remain separate. Open payment from the saved order.
The dialog reviews the unpaid group. Check all listed orders before confirming.

**Cash** offers exact and rounded amounts. These buttons fill the received amount.
Check the change and use the separate confirmation button. A short payment shows
the balance due. Cash and delivery fee inputs accept up to two decimal places.

**QR / PromptPay** opens a confirmation step. Staff must verify the actual transfer
before recording it. The POS does not initiate or verify a bank transfer. In demo
mode use **Simulate PromptPay** and **Confirm simulation** with fictional data only.

## Manual checks

1. In the retail demo, use a keyboard scanner with an Enter suffix. Scan the same
   leading-zero barcode twice. Add a gift note, scan again and check for two lines.
   Try to exceed available stock, then cancel and confirm the original quantities.
2. On an Android tablet, rotate the screen and open and close the sidebar. Check
   the cart, search, keyboard and item dialog in both orientations. Edit a required
   modifier, cancel, reopen and check that the previous choice remains selected.
3. Simulate cash for a fractional bill. Check a short amount, exact payment and
   change. On another order select simulated PromptPay, cancel, verify it remains
   unpaid, then repeat and explicitly confirm. Repeat the [stale bill check](PHASE9A_CHECKOUT.md).
4. On a dedicated test printer, print a mixed order. Verify that only prepared
   items reach the kitchen and that the receipt includes all items, the correct
   tender, change and demo label.

This phase uses the existing ordering and settlement APIs. There are no new shop
settings, database migrations, device protocols or permission changes.
