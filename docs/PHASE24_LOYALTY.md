# Phase 24 · Customer loyalty and rewards

## Shop setup

1. Sign in as an administrator. Open **Business → Customers → Loyalty settings**.
2. Turn on loyalty and set the amount a customer spends to earn one point.
   A new shop starts with loyalty off, a suggested rate of 10 per point,
   one base tier and no rewards. Review these before saving.
3. Name the base tier and add any higher tiers in ascending order. Use zero
   for the base. Add rewards with their point costs. A restaurant might
   offer a drink and a shoe shop might offer cleaning. Save the rules.
4. Open a customer's **Loyalty & rewards** tab and confirm enrollment with
   permission. Use only fictional profiles in the shared demo.
5. Link the customer to each qualifying order **before** the final payment.
   Open their profile to review the balance, tier progress and points history.
6. Select **Redeem**, check the benefit and resulting balance, and confirm
   once. Check for success before handing it over. If the connection drops,
   refresh history and verify the entry before taking any further action.
   Use **Undo** only when the benefit was undelivered or returned.

Rewards are benefits fulfilled by staff. They do not discount an order, create
a payment, change stock or print an extra ticket. A shop can pause the program
or an individual membership. Pausing preserves history and balances. Archived
customers must be restored before staff can change their membership.

## How points work

- Only a fully paid order linked to an active member of an enabled program
  can earn. A partial collection, abandoned attempt, guest order or later
  enrollment earns nothing. No historical sales are imported.
- The server divides the final order total, including delivery and after
  discounts, by the configured amount per point. It rounds down separately
  on each order. At 10 per point, a total of 125.50 earns 12 points.
- The current tier uses lifetime earned points after refunds and corrections.
  Spending points affects the available balance only. Tier thresholds apply
  immediately. Rate changes apply to future sales. An order keeps its original
  rate and a redemption keeps the original reward label and cost.
- A settled refund recalculates the order from cumulative refunds. In the
  example, refunding 25 leaves 100.50 and removes two points. Equal-value
  exchanges keep points. A reversed provider refund restores points. These
  adjustments continue while memberships or the program are paused.
- When a shared split bill has a refund without an order allocation, the
  refund reduces each order's qualifying spend in proportion to its share of
  the bill. For example, a 50 refund on orders of 60 and 40 leaves 30 and 20
  of qualifying spend. This rule is only for loyalty. Financial reports and
  customer purchase histories keep the shared refund separate.
- Removing a link reverses that order's remaining points. A corrected link
  can move an existing award to an active member who joined by the original
  settlement. Linking a previously uncredited sale cannot create new points.
  A refund or correction after redemption can put the balance below zero.
  Later earnings clear that deficit before another reward is available.
- Admins can reverse each redemption once. Pausing blocks new redemptions.
  The program has no expiry, cash conversion or automatic tier benefits.

## Rollout and API

Use the shop's normal Prisma deployment process for the additive migration
`20261228000800_customer_loyalty`. Generate the updated client before building
and restart the API after migrating. No new credentials or dependencies are
needed. Each shop uses its own database. The migration creates four tables
and the LoyaltyAction enum. It leaves existing sales and profiles unchanged.

| Table | Purpose |
| --- | --- |
| LoyaltyProgram | Versioned per-shop rules, including the rate, up to 10 named tiers and up to 30 named rewards |
| LoyaltyMember | One optional membership per customer, with enrollment date, active state and revision |
| LoyaltySale | One record per earning order with the original conversion rate, current recipient and remaining points |
| LoyaltyEntry | Append-only signed changes, linked sales, reward snapshots, staff attribution and unique reversal references |

All routes require an administrator. Responses use private, no-store caching.
The UI uses the returned revisions to guard against double clicks and stale
tabs. A conflicting write returns HTTP 409 and requires a refresh.

| Endpoint | Operation |
| --- | --- |
| GET /api/v1/loyalty/program | Read shop rules and version |
| PUT /api/v1/loyalty/program | Save enabled, spendPerPoint, tiers, rewards and the reviewed version. Each tier or reward contains name and points |
| GET /api/v1/loyalty/members/:customerId | Read the member, rules, balance, tier and 15 recent entries. Pass nextCursor as before for older entries |
| POST /api/v1/loyalty/members/:customerId | Send profileVersion, programVersion, memberVersion and action. Use zero for a new member. Actions are ENROLL, PAUSE, RESUME, REDEEM with reward name, and UNDO with entryId |

Settlement and earning commit together under the shop transaction lock.
A unique order reference prevents duplicate credit. Membership edits and
redemptions use the same lock. Ledger entries determine the balance. The
client cannot set point deltas. Staff activity records configuration and
membership actions without copying customer contacts.

## Manual acceptance

1. Enable a fictional program with a rate of 10, a tier at 10 points and a
   7-point reward. Enroll a demo customer. Check that old sales earn nothing.
2. Link a new order worth 120. Collect part of the bill and verify zero points.
   Finish settlement and check for 12 points and the higher tier.
3. Open the same reward in two tabs. Redeem in one, then try the stale tab.
   Confirm a single deduction, five remaining points and no tier change.
   Undo once and check that the balance returns to 12.
4. Pause the member and check that an ordinary sale still works. Verify a
   waiter cannot open the directory. On Android, check the rules editor and
   redemption confirmation in portrait mode. Verify a normal receipt has
   no private membership details or extra reward printout.
