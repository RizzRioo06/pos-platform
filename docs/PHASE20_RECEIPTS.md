# Phase 20 · Receipts and printer recovery

Open **Orders → Paid → Receipts**, or open a paid order and select **Receipts**.
Staff can check and print the original payment. Admins can also print each
successful Stripe Sandbox refund and each positive retail refund. Exchanges
without a refund produce no refund slip. Recording a payment with the print
option selected still queues the original automatically.

Each payment includes every order settled together, even across a filtered
view. Orders without a payment ID remain individual. Each refund has its own
reference, amount and print history. The original sale keeps its gross total.
Refund slips show the original tender, the shop date recorded, the order
number and the amount in THB. They do not issue money, change stock or
submit kitchen work. The demo and Stripe Sandbox markings still apply.

## Operation

- Open the status row to see requests, timestamps, printer, attempts and
  staff IDs where available. **Refresh history** reads the database without
  dispatching jobs. A queued request remains pending until the worker responds.
- **Print receipt** or **Print refund receipt** requires confirmation. After
  the first request, additional slips are labelled **COPY**. A repeated request
  from the same screen version resolves to the same job.
- If a connection drops, check the paper tray and refresh. While a job is
  queued, dispatched, received, printing or retrying, the POS blocks new
  copies. Check that the correct Android worker is online, logged in, enabled
  and configured for the printer. Check power, paper, pairing or network.
- After a terminal failure, inspect the paper for a partial print before using
  **Retry print**. The earlier failure remains in history.
- If a device stops reporting after claiming a job, allow the two-minute claim
  to expire. Refresh history. An admin can select **Review stalled job**.
  Stop the worker and inspect the printer before confirming. Closing a stalled
  job records uncertain delivery, the closing admin and a cancelled status.
  This sends no copy. A replacement requires a separate confirmation.
- **Printed** reflects the worker acknowledgement. Paper can emerge even
  after a lost acknowledgement. No software check can guarantee that a
  physical printer produced exactly one complete copy.
- If a refund is later reversed, the POS blocks new copies and cancels jobs
  that have not started printing. An already started print cannot be recalled.
  Treat earlier slips marked reversed in history as invalid.

## Upgrade and API

Update the API, web client and Android worker together. No new migration,
dependency or environment setting is required. The existing PrintJob records
hold the shop snapshot, document reference, copy flag and staff ID. Use the
[demo Android instructions](DEMO_LOCAL.md#optional-android-demo) for the isolated
APK. Older workers skip refund jobs, which remain queued until an updated
worker claims them. The existing paper-size settings and printer identifiers
are unchanged.

All paths are relative to `/api/v1/print-jobs` and require a staff bearer token.

| Request | Behavior |
| --- | --- |
| GET /receipts/:id | Paid order ID. Returns tender, documents in integer satang and job summaries, excluding raw payloads and printer exception text. |
| POST /receipts/:id | Accepts documentId (`payment` or an admin-visible local refund UUID), previousJobId (null for the original), paperSize, receiptLanguage and confirmed=true. The server checks the latest history and loads saved amounts under the shop lock. |
| POST /receipts/:id/close-stalled | Admin only. Accepts jobId and printerChecked=true. A current claim, wrong bill or completed job is rejected. |
| POST /claim | Updated Android workers advertise refundReceipts=true. The RECEIPT protocol and normal payment jobs are retained. |
| PATCH /:id/ack | A closed receipt returns 410 to prevent a late worker from starting it. Status changes use conditional writes to protect newer acknowledgements. |

## Manual checks

1. In the fictional demo, pay two orders together. Open **Receipts** in two
   staff windows. Confirm the same copy in both. Refresh and verify one
   additional job for the whole payment.
2. Check a partially refunded sandbox card order as admin. Compare each
   refund with **Payment review**. Verify a waiter can see the payment only.
3. On a test Android device, use simulation first. With a dedicated test
   printer, check 58 mm and 80 mm, demo labels, original method, returned
   amount, reference, COPY marking and readable shop details.
4. Disconnect the test printer before starting a receipt. Verify recovery
   after reconnecting, inspect any partial output and confirm that retrying
   the receipt leaves the paid order, refund, drawer and kitchen unchanged.
