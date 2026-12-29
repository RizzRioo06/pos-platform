# Phase 15 · Cash shifts and reconciliation

One shop database has one optional shared drawer. An admin opens and closes it
under **Business → Cash drawer**. Staff keep their existing checkout permissions.
This is a cash ledger. It does not open physical hardware or move money.

## Before an upgrade

Apply the additive migration `20261228000300_cash_shifts` before starting the new
API, including when a shop does not use shifts. Payment confirmation checks for
an active shift inside the payment transaction. Update the web client after the
API. Follow the separate [local demo](DEMO_LOCAL.md) or
[development](LOCAL_DEVELOPMENT.md) migration instructions for that database.
No reseeding is required. Older payments stay outside shift history.

## Shift workflow

1. Open the drawer with the starting cash, including an explicit zero if empty.
   A shift stays open until closed, even across shop midnight.
2. Take payments normally. A grouped cash payment contributes the bill amount once
   after change. PromptPay is shown separately. Payments made before opening or
   after closing still appear in Reports.
3. Record additional physical cash as **Cash in**. Use **Cash out** for a withdrawal
   and **Cash refund** once when paying a retail return out of the drawer. Include
   a short reference without personal information. A retail return alone leaves
   the drawer unchanged. Returning a [split cash share](PHASE22_SPLIT_PAYMENTS.md)
   automatically adjusts an open drawer. A second manual entry would double the
   payout. Expense records are separate. Manual entries never alter sales or issue payments.
4. Refresh before counting. Expected cash equals the opening float plus cash sales
   and cash in, less cash out and cash refunds. Count the physical cash and review
   the difference. A positive difference is an overage. A negative one is a shortage.
   Confirm to save the closing record. Closed shifts are read-only.

## Concurrent registers and interruptions

Payments, opening, movements and closing share the same database transaction lock.
Each payment or movement advances the revision. Another payment during a count
requires a refresh and recount. If a response is lost, **Retry same request**
reuses the submitted details. If that retry is rejected, the original save
may still have succeeded. **Refresh drawer** and check shift activity before
recording another movement. Reloading does not preserve an unsent drawer form.

The activity list is a snapshot. Refresh to see new payments. Staff names reflect
current accounts, with identifiers retained in the audit history. Open and close
times use the shop timezone. A shift can cross a reporting date boundary, so its
totals may differ from a calendar day's totals.

See the [combined manual test](MANUAL_ACCEPTANCE.md#phases-1417).
