# Phase 25 · Customer retention and loyalty reporting

Sign in as an admin and open **Reports → Business insights → Customer retention
and loyalty**. Choose the usual report period, or apply a custom start and end
date. **Export CSV** includes this section even when it is collapsed. The
existing PDF layouts are unchanged.

## Reading the report

- **Distinct buyers** counts each linked customer once in the selected period.
  If a table has four orders for two profiles, that is two buyers and four
  linked orders. Separate people with the same name remain separate.
- **First-time buyers** have their earliest linked paid order in the selected
  period. **Returning buyers** purchased before it started. Multiple purchases
  within the first period still count as one first-time buyer.
- **Retention** uses the preceding period of the same length. If ten buyers
  purchased then and three came back, retention is 30%. A fourth returning
  buyer whose last purchase was earlier counts as returning but does not
  affect that percentage. With no previous buyers the rate is unavailable.
- **Linked paid orders** shows how much of the shop's activity is represented.
  A low share makes the buyer counts less representative. Unlinked orders
  stay in the ordinary sales totals. Linked gross sales reflect discounts
  and include delivery before refunds.

The report uses the shop timezone, paid orders excluding cancellations and
the same payment date fallback as other sales reports. It uses current order
links, including links to archived profiles. Correcting a link can change an
older report. There is no identity matching by name, phone or payment method.

## Loyalty activity

New members are counted on their enrollment day. Each redemption and reversal
is counted on the day it occurred. The points balance includes paused and
archived members and keeps negative balances.

Opening points plus earnings, signed adjustments, points spent (negative) and
points restored from reversals equal closing points. Adjustments include
refunds, refund reversals and order link corrections. Switching off loyalty
does not erase past activity.

The top ten rewards are grouped by the recorded reward name and ranked by
redemption count. Net points spent subtract reversals. A negative value can
occur when staff reverse an earlier period's redemption. Totals above the
ranking include all rewards. Use general benefit names without personal data.

## Rollout

Update the API before the web client. This phase uses the existing Phase 23
and 24 tables and requires no new migration, environment variables, shop
preferences or dependencies. It does not change payment collection or points
rules. Older API responses without the additional fields still display the
original report.

The existing admin-only `GET /api/v1/reports/insights` endpoint returns
`customers` and `loyalty` aggregates in the same repeatable-read transaction
as the sales summary. No customer contact fields, profile IDs or individual
purchase histories are included. Missing percentages are null and export as
blank cells. The existing CSV quoting and formula protections apply to reward
names. The existing staff and SKU sections remain in the file.

## Manual acceptance

1. In the fictional demo, link two paid orders to the same profile and leave
   another order unlinked. Check that the report adds one buyer, two linked
   orders and one unlinked order. Use an isolated date range or compare with
   the previous totals.
2. Choose a range with a purchase by the same customer in the preceding
   period. Confirm that the buyer counts toward retention. Check a period
   with no prior buyers for the unavailable rate.
3. Redeem and undo a demo reward. Refresh Reports. Check both counts and
   verify that the closing balance returns to its earlier value.
4. On Android in portrait mode expand the report and scroll the reward table.
   Export CSV and compare the signed changes with the screen. Check that the
   file contains no customer contact columns. There are no printer changes.
