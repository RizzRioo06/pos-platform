# Phase 38 — Staff workflows across shop types

## Upgrade

Update all API instances before refreshing staff clients. Older APIs can
silently ignore chosen options on later additions. Older clients can still
add plain items. The updated API rejects a missing required choice, so refresh
staff clients before adding configurable products to existing orders.

This phase uses the existing order, price, stock, cost and payment records.
There are no new migrations, credentials, environment variables, dependencies
or shop settings. Customer storefronts and payment providers are unchanged.

## Adding items

The authenticated `POST /api/v1/orders/:id/items` endpoint accepts optional
`addOnIds` and `modifierOptionIds` arrays of UUIDs for `MENU_ITEM`. The staff
detail screen uses the register catalog and option picker. Staff can search
by name, SKU, barcode, size or color. Custom charges keep their existing flow.

Previously a later addition could skip a required choice or leave option
prices out of the bill. New orders and additions now share line pricing and
storage. For additions, the server checks the item and its assigned options
inside the order transaction. It uses catalog prices, applies eligible box
fees per unit, stores option prices and adjusts tracked stock. Kitchen routing
still follows the order and the product. A rejected addition must leave the
bill, stock and print queue unchanged.

## Finding unpaid bills

Orders opens the saved default service. Explicit `section=table`,
`section=takeaway` and `section=online` links take precedence. All sections
remain available. Tables has separate shortcuts for counter, delivery and
unassigned dine-in orders. The last shortcut adds `unassigned=1`.

**View all open bills** uses `scope=open` and requests paged `OPEN`,
`UNPAID` orders without a shop-day filter. Full bill cards deduct recorded
split shares. **Back to daily history** restores the day filters. Grouped
day cards show that day's open orders before shared collections. An order
link that selects only part of a table or delivery bill shows **Selected
orders**. Use **Review full bill** for the server's current payable balance.

## Verification

Use the [isolated test setup](LOCAL_DEVELOPMENT.md). Automated coverage includes
[pricing, stock and routing](../backend_pos/tests/api/workflowConsistency.test.ts),
[cashier choices](../frontend_pos/tests/cashier.test.mjs),
[filters and live updates](../frontend_pos/tests/orderHistory.test.mjs) and
[switching bill views](../frontend_pos/tests/kitchenReprintDialog.test.mjs).

### Remaining manual checks

Use only a disposable local shop and test equipment.

1. **Restaurant.** Add two units of a 10.00 item to an existing table bill.
   Require a 5.00 size and select a 3.00 extra. Missing size must block
   submission. Expect 36.00 with the choices and 40.00 for takeaway or
   delivery with a 2.00 box fee per unit, before any separate delivery fee.
2. **Retail.** Set counter service as default with kitchen routing off. Open
   Orders, find a sale, add a variant by barcode and check its stock. Try
   exceeding available stock. Cancel the sale and verify stock is restored.
3. **Mixed.** Leave counter, table and delivery orders open. Follow each
   shortcut from Tables. With a local test bill spanning two shop days,
   collect one share. Compare daily history, all open bills and full review.
   Pay the balance on another register and check that the open bill disappears.
4. **Android and printer.** On a test device, add a prepared item with a note
   and a stocked product to the same bill. Confirm the picker fits the screen.
   Check only the prepared item goes to the kitchen and both items appear on
   the paid receipt. With automatic kitchen printing off, verify the receipt
   still prints and there is no kitchen ticket.
