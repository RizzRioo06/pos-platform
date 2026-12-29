# Phase 17 · Recovering a manual order

## At the register

1. When the offline banner appears, keep the draft open. Stock and bills may be
   stale. Reconnect before submitting or taking payment. The register never sends
   a sale automatically on reconnect.
2. If **Create order** times out or returns no confirmation, open **Check Orders
   in another tab**. Compare the time, items and total. On a device that cannot
   open another tab, check from a second signed-in register.
3. **Retry same order** sends the original details, delivery session and request
   key. The API can return an order it already accepted. If the earlier attempt
   never completed, the API can create the sale using the current catalog,
   availability and order rules. Check the resulting total before payment.
4. To move on without a retry, verify the outcome in Orders, acknowledge that
   the sale is resolved and choose **Clear recovery and start a new order**.
   This removes the local recovery record only. Existing orders stay intact.
5. When the original request cannot be restored, review Orders manually. Ask
   the shift lead to reconcile any uncertainty before entering a replacement.

## Scope and limits

- This covers a submitted staff **New Order** request. Unsubmitted carts remain
  in the open editor only. Leaving the page, reloading or losing access to a
  temporary demo can discard them. The register still requires the API for
  order confirmation, payments, stock changes and printing.
- The browser reports whether it has a network connection. An online status
  cannot guarantee that the API is reachable. The manual order request has a
  30-second timeout. A timeout alone cannot establish whether the sale succeeded.
- On supported browsers, before the request is sent, the POS writes one
  encrypted recovery record to tab session storage. It is scoped by deployment,
  API origin, demo generation, staff identity and current login. Restore by
  refreshing the same tab while still signed in. Closing the tab or changing
  logins can prevent restoration. Recovery never stores an additional copy of
  the login token. Staff with access to the active session can still use it.
- Without Web Crypto, including some HTTP LAN setups, only a check-Orders marker
  survives a refresh. Browsers blocking session storage may lose even the marker.
  Keep the screen open for an in-memory retry.
- A confirmed response clears the record. An explicit first-attempt validation
  rejection returns the draft for correction. A missing response, damaged
  record or conflicting request key requires review. Recovery never depends
  on reloading the catalog, which may have sold out since the original sale.

## Local acceptance checks

Use the [fictional local demo](DEMO_LOCAL.md) and a test printer only.

1. Open **New Order**, add a product and simulate browser offline mode. Verify
   that submission is unavailable. Reconnect and verify that the cart stays
   unchanged and no order appears before an explicit submission.
2. Block the manual order POST in local browser developer tools. Submit a
   fictional sale. Unblock the request and refresh the original tab. In a
   supported browser, verify the recovery summary, then select **Retry same
   order** once. Check Orders and product movements for exactly one sale.
3. On Android repeat with a mixed cart. Keep the screen open when prompted.
   Verify the kitchen receives only the prepared items and the test printer
   produces one ticket for the recovered sale.
4. For a recorded sale with a lost response, use **Check Orders** first.
   Verify one stock deduction and one ticket. Clearing recovery must leave
   the sale visible. Do not use production data for these checks.

Run the component and request tests with
`npm run test:manual-orders --prefix frontend_pos`.
