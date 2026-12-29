# Deferred payment work

Payment workflows belong to each shop. Industry templates can suggest defaults.
The shop chooses its checkout flow. Keep business settings separate from provider
credentials, which belong to deployment configuration. Preserve existing features
and sandbox safeguards. These are candidates for later work, outside Phase 23.

- **Restaurants** may need a table QR, one checkout covering multiple orders,
  guests paying selected orders or items, equal shares, and a cashier fallback.
  Keep the existing single-order Stripe limit until group settlement is safe.
- **Retail** may need immediate counter checkout, barcode-based returns, size
  exchanges, price differences and refunds to the original tender.
- **Service shops** may need deposits, balances due at pickup and cancellations.
- **Shared safeguards** include authorizing exactly which orders a payer can see,
  reserving balances across competing sessions and the cashier, expiring stale
  attempts safely, verifying webhooks, and making settlement and receipts idempotent.
  Define how refunds are allocated across orders and reconcile them with shift
  reports before expanding online payments.

A customer profile identifies the customer associated with an order. It never
authorizes payment, establishes who paid a shared bill or grants order access.
