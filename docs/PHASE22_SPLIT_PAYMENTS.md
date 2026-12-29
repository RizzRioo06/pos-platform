# Phase 22 · Split payments

## Cashier workflow

Open **Orders → Confirm Payment → Split payment**. Apply discounts first.
The ordinary one-payment path is still available until the first share is recorded.

| Selection | How it works |
| --- | --- |
| Custom amount | Enter the amount this payer owes. Choose **Remaining** for the last payer. |
| Equal shares | Enter 2 to 100 people. A bill of ฿100 for three collects ฿33.34, ฿33.33 and ฿33.33. |
| Items | Choose entire active lines, including their quantities, extras and discounts. The last share includes the delivery fee. |

Choose cash and enter the actual amount handed over. Give the displayed change.
For PromptPay, verify the deposit in the shop account before confirming the share.
Demo mode simulates both methods. A manual confirmation records a transfer and
does not initiate one.

Every successful share appears in the payment dialog. **Share receipts** opens
the print history for individual contributions. The final payer can request
one combined receipt. Reprints are marked as copies. After settlement, open
**Orders → Paid → Receipts** for individual or combined documents.

**Close and keep recorded shares** leaves the balance open. Reopen the
order with **Continue split payment**. If a response is lost, use **Refresh
balance** and compare the amounts and times before collecting more money.
A closed or empty review can mean another cashier has already settled the bill.
Check the paid history before retrying.

The first share freezes the split method, order membership, discounts and
fees. Additional orders on that table or delivery session must wait until
settlement or reversal. Admins may return the last share in full before
settlement. Verify the original payment, return the money through the same
channel, then record the correction and its reason. Repeat in reverse order
to unlock the original bill. Wait for pending share receipts to finish first.

## Stripe Sandbox and refunds

For a single eligible restaurant order, record the staff portion first.
The customer can pay the remaining balance using their original private
Checkout link. For example, on ฿2,500, staff can collect ฿1,000 in cash
and confirm ฿1,000 by PromptPay. The customer can then use Stripe Sandbox
for the final ฿500. The amount is recomputed under the shop order lock at
reservation and on confirmation. A verified payment settles the bill once.
Active Checkout blocks staff collection and reversals. A cancelled or expired
session leaves successful shares intact.

A customer key authorizes one order. A group with several orders stays
cashier-managed. Multiple independent online shares and card-first splits
are outside this workflow. Existing Stripe amount limits and retail exclusions
remain in effect. Follow the [sandbox setup and test guide](PHASE18_STRIPE_SANDBOX.md).
No live payment configuration is required.

- For a settled manual share, an admin opens **Receipts → Refund this share**.
  Enter a partial or full amount and a reason. Verify the money was returned
  before saving. The POS records the action and creates a refund receipt.
  A cash refund adjusts the active drawer automatically. Avoid recording
  it a second time in Cash drawer.
- For the online portion, use the existing Stripe refund action on the
  order. Stripe refunds cannot exceed the amount paid through Stripe.
- Bills containing tracked retail merchandise keep the item return and
  exchange workflow. Manual share refunds are disabled for the whole bill
  to prevent refunding an item twice. Retail drawer adjustments follow
  the [existing drawer procedure](PHASE15_CASH_SHIFTS.md).

## Developer notes

Migration `20261228000600_split_payments` adds `Order.splitBillId`, the
`SPLIT` payment method, `SplitTender` and `SplitRefund`. Older sales retain
their existing payment IDs and methods. Regenerate Prisma and apply the
additive migration before running the new API. Update the Android worker
before printing. Only workers advertising `splitReceipts` may claim split
documents. No new secrets, environment variables or dependencies are required.

- `GET /api/v1/payments/:orderId/review` returns the original total, the
  current pricing snapshot in `discountVersion` and, on open splits,
  `split.paid`, `split.remaining` and the ordered `split.tenders`.
- Staff use `POST /api/v1/payments/:orderId/split` with a unique UUID
  `requestId`, snapshot `version`, previous tender ID or null in
  `previousId`, `amount`, `share` and `tender`. Selection modes are
  `CUSTOM`, `EQUAL` with `people`, or `ITEMS` with `itemIds`. Cash includes
  `received`. PromptPay requires `verified: true`. The response contains
  the updated review or the completed payment.
- Admins use `POST /api/v1/payments/:orderId/split/return` with
  `action` of `VOID` or `REFUND`, `requestId`, `tenderId`, `amount`,
  `expectedRemaining`, `reason` and `returned: true`.
- Staff amounts are in baht with up to two decimal places. Equal shares
  use integer satang and round up the next share from the remaining balance.
  Stripe and printer document amounts use satang. The API rejects stale
  snapshots, duplicate requests, conflicting selections and excess payments.
- Each collection, drawer entry and audit event commits in a single transaction.
  The order remains unpaid during partial collection. At zero balance the group
  receives one payment ID and a paid timestamp. Fulfillment stays separate.
  Sales appear on the shop day of final settlement. The drawer records each
  manual share when collected, even across shifts. Cashier totals credit
  each share to its operator and count orders once on the last share.
  Returned open shares stay out of sales and refunds. Settled refunds reduce
  net sales on the refund date.

## Manual checks

Use fictional local demo data and a dedicated test printer.

1. Split ฿100 among three people on a narrow screen. Collect the first
   payment with ฿50 cash and check ฿16.66 change. Close and reopen the
   bill. Try a stale payment from another tab. Finish by simulated PromptPay
   and cash, then compare receipts, drawer movements and reports.
2. Split a discounted delivery by item. Confirm each line disappears once
   chosen and the last share includes delivery. Check a waiter cannot undo
   a share. As an admin, return the last share and confirm the line reappears.
3. On a single customer order, collect a cash share and open Stripe Sandbox
   for the balance. Cancel, resume, finish with a test card, then refund part
   of the card share. Compare the original receipt and refund receipt.
4. On the updated Android demo worker, print an individual share, the combined
   bill, a copy and a refund. Check the available 58 mm or 80 mm device,
   English and Myanmar output, cash change and Sandbox markings.
