# Phase 21 · Discounts and promotions

## At checkout

Open an unpaid order in **Orders**, open its payment dialog and choose
**Discounts & promotions** as an admin. Select one item line or the entire
unpaid bill. A table or delivery session can contain several orders. A
takeaway bill contains one order.

- Enter a percentage, a fixed amount off, or a lower unit price for one line.
  A line covers its entire quantity. To reverse a change, select **Remove discount**.
- Enter an operational reason without personal details, or choose a saved offer.
  Check **Preview** and then **Apply change**. Returning to payment or closing
  before applying leaves the bill unchanged. Saving an offer only adds it to
  the list.
- For a recurring offer, expand **Save as a reusable offer** and enter an
  inclusive date range. Availability follows the shop time zone. Admins
  choose when and where to apply it. Select **Disable offer** to retire it.
  Existing sales and previously applied amounts stay unchanged.
- Waiters can collect the updated balance and see the discount. Admins can
  review the operator, reason, order and old and new totals in **Staff activity**.
  Customer screens and receipts only show monetary adjustments.

## Calculation and settlement

The API uses the saved unit price times quantity. Extras, packaging and
delivery keep their original fees. A new adjustment replaces the discount on
the selected lines. For example, two items costing 40 each plus a 5 packaging
fee total 85. A 10% adjustment removes 8, leaving 77. Replacing the first
item's discount with 6 leaves 75. Clearing that line leaves 81.

Amounts are allocated in integer satang. Percentages round half up once
across the selection. A fixed amount or rounded percentage is divided by
base price weight. The largest fractional remainders receive any leftover
satang, with line ID breaking ties. Free or negative adjusted items are
rejected. Each tracked retail unit must retain at least one satang.
New items start at full price. Cancelling an item removes only its share.
Preview the whole bill again to include later additions.

The API checks the saved bill version, group membership, active Checkout
attempts and promotion dates while holding the shop order lock. It recalculates
the preview on save and commits prices and audit records together. If a
request times out, refresh the bill before trying again. An active Stripe
Checkout must finish or be cancelled before repricing. Already-paid sales
use the existing refund workflow.

Cash, manual PromptPay, Stripe Sandbox, receipts and sales reports use the
saved reduced total. Stripe still checks the expected amount and confirmed
transaction independently. Online eligibility rules still apply. Retail
returns use the difference between cumulative rounded shares so that three
equal units sold for 29 return 9.67, 9.66 and 9.67. Equal-price exchanges
compare the original unit price. **Discounts applied** in Business insights
and its CSV is informational. Gross sales already reflect discounts, and
refunds are deducted once when calculating net sales.

## Schema and API

Apply the additive migration `20261228000500_sale_discounts` and regenerate
the Prisma client before starting the updated API. The local demo uses
`npm run prisma:generate --prefix backend_pos` and `npm run demo:migrate`
after verifying the dedicated demo target. Update the Android print worker
to display the new discount rows. There are no new environment variables.

- `OrderItem.discountAmount` stores the line reduction and
  `Order.discountAmount` sums the active reductions. Both default to zero
  for existing records. The original unit price is preserved. The stored
  line total, subtotal and grand total include the reduction.
- `SalesPromotion` stores the name, kind, value, shop dates and creation and
  disable timestamps. The existing audit table stores the promotion reference,
  reason, affected line IDs and old and new amounts for each order.

All paths below are relative to `/api/v1/payments`. The existing review
requires staff login. All promotion and adjustment operations require admin access.

| Method and path | Purpose |
| --- | --- |
| GET `/:orderId/review` | Current unpaid group and opaque `discountVersion` |
| GET `/promotions` | Shop date, active offers and future offers |
| POST `/promotions` | Save a name, rule, `startsOn` and `endsOn` in YYYY-MM-DD |
| PATCH `/promotions/:id/disable` | Retire an offer |
| POST `/:orderId/discount/preview` | Validate and return before, after and total savings without writing |
| PATCH `/:orderId/discount` | Validate the same request again, save and return the latest group |

Preview and apply accept `version` from the review, `itemId` (null for the
whole group) and `adjustment`. Use `CUSTOM` with a reason and rule,
`CLEAR` with a reason, or `PROMOTION` with a promotion ID. A rule has
a kind of `PERCENT`, `FIXED` or `UNIT_PRICE` and a positive numeric value
with up to two decimal places. Send prices in baht. Stripe payment views
continue to use satang for both amount and discount.

## Manual checks

Use fictional orders in the local demo and a dedicated test printer.

1. On a narrow screen, preview the example above. Verify the customer total
   changes only after applying. Try a line override, removal and a scheduled
   offer. A waiter should see the reduced total without editing controls.
2. Open the bill on another device before applying an adjustment. Confirm
   the stale amount is rejected. Start Stripe Sandbox Checkout at the new
   amount and verify the bill is locked. Cancel, retry and complete with
   a [sandbox test card](PHASE18_STRIPE_SANDBOX.md). Compare the customer
   history, staff activity, payment, report and CSV.
3. On Android, print the sale, a copy and a delivery slip on the available
   58 mm or 80 mm printer. Check English and Myanmar output. A multi-unit
   line should show its discount once. Verify the paid total and change.
   Print a partial refund separately and check the original receipt stays intact.
