# Phase 18 · Stripe Sandbox for restaurant orders

This is an optional payment path in the existing restaurant app. It runs in the
isolated local demo. Use fictional customer details, test cards and a dedicated
Stripe sandbox. Never use a real card, banking app or real QR transfer.

## Local setup

1. Start Docker Desktop. From the product root, install dependencies according to
   [local development](LOCAL_DEVELOPMENT.md) if needed. The backend lockfile includes
   the official `stripe` Node SDK. Run `npm run prisma:generate --prefix backend_pos`
   with your verified local configuration. Stop an old demo API before migrating.
2. For an existing demo, run `npm run demo:db` and `npm run demo:migrate`. For a
   fresh checkout follow [first setup](DEMO_LOCAL.md#first-setup-on-another-checkout),
   including the first fictional seed. Do not reseed or reset an existing shop.
3. In Stripe's account picker, choose **your sandbox**. Open [API keys](https://dashboard.stripe.com/apikeys)
   in that sandbox and reveal or create a sandbox secret key. Verify the sandbox
   name again before copying the key. Hosted Checkout uses a redirect, so this
   app needs no publishable key, Stripe.js or client-side card form.
4. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli/install). On macOS
   with Homebrew, use `brew install stripe/stripe-cli/stripe`. Run `stripe login`
   and authorize the same sandbox in the browser. Check `stripe login list` and
   use `stripe switch` if needed. Never pass a secret in a command or use live mode.
5. For first setup, keep this listener running in a separate private terminal.
   It forwards events to the local API and prints a signing secret. Skip this
   step on subsequent starts if the secrets are already configured.

```sh
stripe listen \
  --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,payment_intent.succeeded,payment_intent.processing,payment_intent.payment_failed,refund.created,refund.updated,refund.failed \
  --forward-to http://127.0.0.1:4002/api/v1/stripe/webhook
```

6. In the ignored **backend_pos/.env.demo** file add the following settings. Replace
   both placeholders locally. Use the signing secret printed by this listener.
   A Dashboard webhook has a different secret. Never put these values in a
   `VITE_` variable, a shared file, a screenshot, a ticket or Git.

```dotenv
STRIPE_SANDBOX_ENABLED=true
STRIPE_SANDBOX_SECRET_KEY=sk_test_<sandbox-secret>
STRIPE_SANDBOX_WEBHOOK_SECRET=whsec_<cli-listener-secret>
STRIPE_SANDBOX_PROMPTPAY=false
```

7. On subsequent starts, run `npm run demo:stripe` from the product root in
   place of the first-time listener. Keep just one listener running. The helper
   uses the sandbox key in the demo file and checks the signing secret without
   printing either value. If they differ, repeat steps 4–6 and restart the API.
   Start `npm run demo:api` and `npm run demo:web` in separate terminals. Customer
   orders must start at [127.0.0.1](http://127.0.0.1:5175/waiter) so the return
   URL has the same browser origin. Use the same tab throughout. Use the
   [staff login](http://localhost:5175/login) in a separate window. Local demo
   staff credentials are intentionally public. Keep the demo on loopback.
8. Place a fictional order for at least 10 THB, then choose **Pay online**.
   Check Stripe's sandbox label before entering test data. After returning,
   view **Orders**. In admin, open the matching order under **Orders**, expand
   **Stripe Sandbox** and compare the session, intent, charge, method and amount
   with the sandbox Dashboard. Refresh the list if it was open before checkout.
9. For QR tests, check [payment method settings](https://dashboard.stripe.com/settings/payment_methods)
   in the same sandbox and enable PromptPay there if eligible. Set
   `STRIPE_SANDBOX_PROMPTPAY=true`, restart the demo API and open a **new** session.
   Stripe decides whether the option appears. Use only Stripe's sandbox simulation.
   Leave it off if unavailable. The staff's manual PromptPay flow is independent.
10. Before switching keys, resetting the demo or disabling the integration, resolve
    pending refunds and finish or expire open sessions. Stop the CLI, set
    `STRIPE_SANDBOX_ENABLED=false`, remove the secret values and restart the API.
    Turning it off does not expire a remote session or release an unresolved bill.

All four settings are backend-only. Both flags default to false. Enabling requires
the two secrets, the verified local demo target or the dedicated loopback test
database. The server rejects production, visitor workspaces, hosted and LAN demos,
live keys and signed live events. Existing deployments need the additive migration
**before** this API version even with Stripe disabled. No deployment is required
to run this guide.

## What happens to an order

1. **Place the order once.** The existing public order endpoint checks the menu,
   prices, fees and stock, stores the order, creates kitchen work and remembers
   the random submission key. The UI keeps that key in tab storage for sandbox
   payment access. Shared table IDs and order numbers alone grant no access.
   If the tab is lost, have an admin check the order. Never duplicate the order.
2. **Reserve a payment.** The API locks the shop's mutable orders, sums active
   saved line totals using decimal arithmetic, adds the saved delivery fee and
   checks the stored totals and the customer's last displayed amount. For
   example, 125.50 THB becomes 12,550 integer satang. The customer pays one
   order. Other orders at the table remain available for later staff settlement.
   Stock-tracked retail items with the separate returns workflow stay with staff.
3. **Visit Stripe.** A unique active slot protects the order during checkout.
   A 40-minute hosted payment session contains one THB line, the order reference
   and the local attempt ID. Server calls happen outside database transactions.
   The attempt ID doubles as the provider idempotency key, so a timeout or
   double tap can resume the same attempt. The app never handles card details.
4. **Verify the result.** The webhook route receives the original bytes before
   Express JSON parsing. The SDK checks the signature and timestamp. The server
   retrieves the Checkout Session with its PaymentIntent and latest charge.
   It checks the order and attempt references, currency, exact amounts, sandbox
   mode and actual method. Payment requires a complete paid session, a succeeded
   intent and a paid charge. A browser return only requests this same server check.
   A forged success URL cannot settle the bill.
5. **Settle once.** A database transaction records the event ID, payment and audit
   entry together. A successful payment updates the original order's tender and
   payment time. It never repeats stock deductions, kitchen tickets or fulfillment.
   A socket notification follows commit. A replay or another event for the same
   payment does not count a second sale. Online payments never increase cash.
6. **Recover safely.** A declined card may leave Checkout open. Try a different
   test card in that session. Returning with the back link leaves the session
   resumable. **Cancel checkout** or admin **Expire checkout** asks Stripe to
   invalidate it and rechecks the outcome. An expired or terminal failed attempt
   can be replaced. Processing payments remain locked. The cashier sees the
   affected order in the group payment dialog and can refresh before collecting.
   After a timeout the customer must check the status before retrying. Use **Check status** or
   **Refresh payment** after a lost notification. Staff collection, cancellation
   and price changes are blocked while Checkout can still collect this order.
7. **Refund separately.** Admins enter an amount or select the remaining balance,
   confirm, then submit. A pending refund reserves the balance. If a response is
   lost, refresh and use **Retry same refund**. Unknown requests older than
   23 hours require sandbox Dashboard review before another refund. PromptPay
   refunds can require customer action or asynchronous confirmation. Never enter
   real bank details. Only a succeeded refund reduces net sales on its recorded
   completion day. The original order stays paid for gross sales, receipt history
   and protection against recollection. Its Stripe record displays partial or full
   refund status. If Stripe later confirms a refund failed or was cancelled,
   the POS corrects the refunded total, restores the refundable balance and
   flags the failure. The sale stays paid. Refunds do not restock items,
   reverse fulfillment or move cash.

## API and data

All paths below are relative to `/api/v1`. All Stripe endpoint monetary fields
are integer satang. The pre-existing order API continues to use baht.

| Method and path | Access and purpose |
| --- | --- |
| POST /orders | Existing public submission. An enabled demo signals `stripeSandbox` alongside the returned order. |
| GET /stripe/orders/:id | Original `X-Order-Key` from the public order submission. Returns sanitized state, active attempt ID and amount. |
| POST /stripe/orders/:id/checkout | Same key and `{expectedAmount}`. Creates or resumes Checkout and returns a URL or null when already processing. |
| POST /stripe/orders/:id/sync | Same key and `{attemptId,cancel}`. Rechecks or expires only that active attempt. |
| POST /stripe/webhook | Stripe-signed raw JSON. Events are listed in the CLI command above. |
| GET /stripe/admin/:id | Admin bearer token. Lists session, transaction and refund history for one order. |
| POST /stripe/admin/:id/sync | Admin bearer token and `{attemptId,cancel}`. Reconciles or expires the active checkout. |
| POST /stripe/admin/:id/refunds | Admin bearer token and `{requestId,amount,expectedRemaining}`. Reuse the UUID for an uncertain request. |

Migration `20261228000400_stripe_sandbox` adds `CARD` to the existing method enum,
a separate `StripePaymentState` enum and three new tables. No old migration,
order, customer or receipt is rewritten.

- **StripePayment** links one order to many historical attempts. Unique session,
  intent and charge IDs, active slot, amount, currency, method, failure code,
  expiry, creation, update and payment times support reconciliation.
- **StripeRefund** links refund requests to attempts and stores the local request
  ID, provider reference, requesting admin, amount, status and timestamps.
- **StripeWebhookEvent** stores the unique processed event ID, type and time.
  No event body, card number, CVC, secret or hosted URL is stored.

## Acceptance checklist

Use any future expiry and a three-digit test CVC. See [Stripe testing](https://docs.stripe.com/testing).

| Scenario | Expected result |
| --- | --- |
| Visa credit `4242 4242 4242 4242` or debit `4000 0566 5566 5556` | One paid order, Card receipt, unchanged kitchen status and cash balance. |
| Decline `4000 0000 0000 0002` or insufficient funds `4000 0000 0000 9995` | Checkout reports the failure. Retry with a successful test card on the same order. |
| Leave Checkout and cancel, then retry | No charge. Staff can collect after confirmed expiry, or the customer can retry. |
| Cashier opens a bill during Checkout | The group identifies the active order and blocks manual payment. Refresh after cancellation or payment. |
| Staff take cash after cancellation | Returning customers see Paid to staff and cannot pay twice. |
| Lost response or payment processing | Check status remains available. No new payment while the outcome is uncertain. |
| Leave an open session for 40 minutes | An expiry notification or status check releases the order. |
| Two clicks, missing redirect, duplicate signed events | One session per attempt, one sale and no additional kitchen work. |
| Stop listener after Checkout opens, then return | Server sync can verify payment. Restart the listener and check the secret before more tests. |
| Admin refunds 25 THB of 125.50 THB, then the balance | 100.50 THB remains after the first success. Full refund leaves zero refundable. Waiter access must fail. |
| PromptPay, if shown | In Sandbox choose PromptPay, Pay, **Simulate scan**, then **Authorize test payment**. Confirm Paid and PromptPay on the same order. Never scan with a bank app. |
| A previously successful refund fails | Verify the warning, corrected net sales and restored refundable balance. The original bill stays paid. |
| Manual cash and manual PromptPay, no Checkout | Existing group, change, cash shift and receipt behavior remains available. |

The local API tests use mocked Stripe transport responses, real SDK signature
verification and the dedicated test PostgreSQL database. The browser component
tests use simulated API responses. These checks do not prove account eligibility
or a real sandbox redirect. Generic CLI fixtures lack local order metadata. Use
a real **sandbox order** from this app for the end-to-end check.

## Official references

[API keys](https://docs.stripe.com/keys) · [Checkout Session creation](https://docs.stripe.com/api/checkout/sessions/create) ·
[Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment) · [Expire a session](https://docs.stripe.com/api/checkout/sessions/expire) ·
[Signature verification](https://docs.stripe.com/webhooks/signature) · [CLI listen](https://docs.stripe.com/cli/listen) ·
[Idempotency](https://docs.stripe.com/api/idempotent_requests) · [PromptPay](https://docs.stripe.com/payments/promptpay) ·
[Refunds](https://docs.stripe.com/refunds) · [Currency limits](https://docs.stripe.com/currencies)

