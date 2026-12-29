# Phase 35 · Remaining manual checks

Use the **fictional local demo** and a dedicated test printer. Keep Android
background printing off until you inspect the queue. Use only simulated
money and test cards. Leave the running demo intact. Do not reset or reseed it.

**Run record** — date ______ · browser/device ______ · printer and width ______

Open [staff login](http://localhost:5175/login) on the Mac and
[customer ordering](http://127.0.0.1:5175/waiter) in a separate browser window.
Use the displayed demo accounts. If the services have stopped, follow
[Start the prepared demo](DEMO_LOCAL.md#start-the-prepared-demo). From the
project root, run `npm run demo:check`. This reads status without making sales.
For a phone, use the [USB instructions](DEMO_LOCAL.md#optional-android-demo).
Loopback QR codes need port forwarding on the scanning device.

Check a box only after seeing the expected result. For a failure record the
case ID, order number, expected and actual result, and a screenshot without
keys, QR payment details or Checkout links. Mark unavailable hardware or
payment methods **untested**. Pause collection if a payment is uncertain.

## Before placing orders

- [ ] **01 · Previous work.** In **Orders → Stripe Sandbox · Payment review**
  open **Open or pending** and use **Check Stripe** for any old checkout.
  Verify the result against the test Dashboard. In **Orders → Paid → Receipts**
  refresh outstanding jobs. Identify any earlier requests before connecting
  a printer. Leave unresolved payments alone and use fresh orders below.
- [ ] **02 · Access and mobile layout.** Use separate admin and waiter sessions.
  The waiter can take an order but cannot save shop settings or issue a refund.
  On a narrow screen, open a long order, show the keyboard and dismiss a dialog.
  Totals, cancel and confirm remain reachable. Logout blocks staff access.
- [ ] **03 · Setup.** Record the original Ordering settings, hours, fees, kitchen
  mode and today's report totals. In **Settings → Branding → Demo catalogs**
  add **Stride Demo Goods** twice. The second import skips existing products.
  Prices, counts and ordering settings stay unchanged on repeat. The new
  demo products will remain available after the test.

## Restaurant and mixed sales

- [ ] **04 · Table QR.** Enable table orders and automatic kitchen tickets.
  Use the kitchen screen for this section if available. Choose two open empty
  tables A and B. Scan A, add a dish with a modifier and note, then submit.
  Only A gains the order. Reload and confirm one order and one kitchen entry.
- [ ] **05 · Mixed bill.** Add a prepared item and one stocked shoe to A.
  The kitchen receives only the prepared line. The bill includes all active
  lines, and only the sold size loses one unit. Refresh the kitchen screen
  after completing the dish. The balance remains payable. Pay the **group**
  once by staff cash with printing unchecked. Check change and receipt history.
- [ ] **06 · QR purpose and hours.** Rename an empty dining table and open
  its earlier code. The same table is selected. Manually close it and verify
  a new order is blocked. Open the delivery QR and confirm it asks for a
  destination. Restore the name and availability.
- [ ] **07 · Specials and delivery.** Put a fictional dish in a scheduled
  category. Assign it to another weekday, then to today in the shop time zone.
  Refresh both menus and check it appears only when scheduled. Place two
  delivery orders in one customer session before payment. Verify the required
  address and a single delivery fee across the group. Settle once.
- [ ] **08 · Split and reconnect.** On a fresh prepared order collect part
  in cash. Close and reopen the split. The first share remains recorded.
  Complete the remainder as a simulated staff PromptPay transfer. Refresh both
  sessions. Check one settled sale and the two correct amounts.

## Stripe test mode

Run `npm run demo:stripe` in a separate terminal and wait for the verified
listener. Keep one listener running. Follow the [Stripe guide](PHASE18_STRIPE_SANDBOX.md)
if it reports a mismatch. Use an independent prepared takeaway order of at
least ฿10 for each scenario. Keep the customer tab open. Verify the test
label before entering any card. Use a future expiry and a three-digit test CVC.

- [ ] **09 · Card and duplicate prevention.** Open **Pay online** twice
  quickly. While Checkout is active, the cashier cannot collect that order.
  Use `4242 4242 4242 4242`. Reload after return. Customer history, admin
  and the test Dashboard agree on one payment in THB. No second ticket or
  stock deduction. Repeat with debit `4000 0566 5566 5556`.
- [ ] **10 · Failure and retry.** Try decline `4000 0000 0000 0002` and
  insufficient funds `4000 0000 0000 9995`. Neither marks the bill paid.
  Retry successfully on that same order. Only one payment succeeds.
- [ ] **11 · Cancellation and expiry.** Return without paying. Confirm
  cancellation in the POS and wait for the server to release the bill.
  Retry on the original order. For expiry, leave a separate Checkout open
  for 40 minutes while doing other checks. **Check Stripe** should confirm
  expiry before another collection. An already expired test order can cover
  the recovery check if its status is verified.
- [ ] **12 · Partial and full refund.** Refund part of a successful card
  payment as admin. Verify the exact remaining balance before refunding it.
  The refundable amount reaches zero. Compare the two refund records,
  original receipt and net sales. No cash is added to the drawer.
- [ ] **13 · Online PromptPay if offered.** Use Stripe's **Simulate scan**
  and **Authorize test payment** only. Verify the correct order, method and
  amount. Never use a banking app. Record unavailable if the option is absent.

## Retail, stock and receipts

- [ ] **14 · Counter sale.** Finish open split bills first. In **Settings →
  Ordering** select **Retail**, review the fees and hours, and save.
  Under **New sale**, choose **Use walk-in customer** and scan or type
  `00100200` (blue Harbor runner, size 38). No table is required. Record stock
  for sizes 38 and 39. Pay cash with printing off. Only 38 drops by one.
  No kitchen alert or ticket appears. The paid receipt remains available.
- [ ] **15 · Return or exchange.** As admin return that size 38 to stock.
  Its count recovers and net sales decrease by the refund. A second return
  of the same unit is blocked. On a fresh sale try an equal-price exchange to
  size 39. Check 38 comes back, 39 decreases and no extra refund is created.
- [ ] **16 · Ordinary Specials.** Create a temporary category named
  **Specials** with scheduling off and assign a stocked accessory to it.
  Search and scan it at checkout. It remains sellable without a weekday
  assignment. Cancel the test order and confirm the unit returns to stock.

## Android and final review

- [ ] **17 · Background receipt.** With automatic kitchen tickets still off,
  pair only the test printer. Enable Android background printing. Let prior
  queued requests finish and identify them by order number. From a new paid
  counter order request a receipt once and background the app. Expect one
  matching original, correct tender, demo marking and no kitchen output.
- [ ] **18 · Recovery and layout.** Before another receipt, disconnect the
  printer. The order stays paid. Check the tray and refresh history before
  reconnecting. Retry only after a confirmed failure. A deliberate reprint
  shows **COPY**. Check long names, totals, Thai and Myanmar text on each
  supported paper width. See [receipt recovery](PHASE20_RECEIPTS.md).
- [ ] **19 · Kitchen paper.** Restore table service and choose printed kitchen
  tickets after finishing open screen work. Submit a dish with a note and
  merchandise together. One kitchen ticket contains only the dish and note.
  Check a delivery slip on the test device if the shop uses delivery.
- [ ] **20 · Close out.** Compare paid sales, refunds, net totals, cash and
  stock changes with your recorded starting values. Open the report PDF on
  the device and check readability. Restore changed settings, table names,
  item categories and printer preferences. Confirm the original table QR
  works again. Stop the test listener after outstanding payments resolve.

Hold release for duplicate charges, missing balances, incorrect stock,
cross-table orders, unauthorized changes or unexplained printing.
