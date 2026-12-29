# Phase 23 · Customer profiles and purchase history

## Using the directory

Open **Business → Customers** as an admin. Search by name, phone or email.
Select **New customer** to save a profile with permission. Give people with
the same name a distinguishing contact when possible. A short identifier helps
distinguish namesakes. Shared demos have shared admin accounts. Use fictional
information only.

- In **New Order**, choose **Link customer (optional)**. Search for an active
  profile or create one without leaving the cart. The shop can still take
  walk-in, QR and delivery orders without a profile. The order name and
  delivery fields stay independent. Creating a profile saves it immediately,
  even if the order is abandoned.
- For an existing order, open **Orders → order details → Customer profile**.
  Select a customer and choose **Save link**. To correct a mistake, change
  the customer or select **Unlink → Confirm unlink**. Only that individual
  order changes, including on a shared table.
- Open a profile to inspect paid purchases, items, recorded returns and
  exchanges. Follow an order number to see the original order. The summary
  counts paid, uncancelled orders after discounts and before refunds. Refunds
  appear separately on the relevant sale. A shared bill refund that cannot
  be attributed to one order is flagged. There is no estimate of personal
  net spend or inference about who tendered the money.
- Under **Edit customer**, check **Archive profile** and save. Archived
  profiles keep their links and history. To restore one, select **Archived
  customers**, open it, uncheck the archive option and save. Archiving does
  not erase personal data.

## Implementation and rollout

Apply migration `20261228000700_customer_profiles` to the intended shop database
and regenerate the Prisma client before starting the updated API. No new
environment variables, dependencies or seed data are needed. Each shop uses
its own deployment and database. Existing sales are left unlinked. There is
no automatic matching by order name, phone, table, payment or delivery text.

- `CustomerProfile` stores a display name, optional phone and email, active
  state, revision and timestamps. Phone digits and trimmed lowercase emails
  must be unique across both active and archived profiles. No country code
  is inferred. Omit shared contacts when necessary.
- `CustomerOrder` has a unique order ID, customer ID, link ID and timestamp.
  Keeping this relationship separate avoids adding profile fields to standard
  order responses, kitchen events or print jobs. Ordinary order details still
  appear wherever the existing shop workflow requires them.
- Changes use the existing shop transaction lock. Profile revisions and link
  IDs reject stale writes. A manual order and its link commit together, with
  the selected reference included in the order retry key's request hash.
  Staff activity records the actor, action and identifiers without copying
  customer contact information.
- History uses saved sale names, SKUs and prices. Older lines without a
  saved name can fall back to the current catalog label. Summaries and pages
  read the same database snapshot. The newest paid orders appear first, with
  order ID breaking timestamp ties. Each page contains up to 20 orders.

## Admin API

The following paths are relative to `/api/v1`. Directory responses use private,
no-store caching. All customer routes require an authenticated administrator.

| Method and path | Purpose |
| --- | --- |
| `POST /customers/search` | Send optional search text, archived flag and cursor in the body to keep contact searches out of URLs. |
| `POST /customers` | Create a profile with name, phone and email. Use null for unused contacts. |
| `PATCH /customers/:id` | Send the contact fields, version and isActive to edit, archive or restore. |
| `GET /customers/:id` | Read the profile, purchase summary and history. Pass the returned nextCursor as cursor for older purchases. |
| `GET /customers/orders/:orderId` | Read the current link or null. |
| `PUT /customers/orders/:orderId` | Supply expectedLinkId and a customer reference containing id and version. Use null for an absent link or to remove the customer. |
| `POST /orders/manual` | Admins may include customerProfile with id and version. Existing staff orders without a profile are unchanged. |

## Manual acceptance

1. In the local demo, create a fictional customer. Search by part of the
   phone number. Try saving that number with different punctuation in a
   second profile and check the duplicate warning.
2. Link a new order. Confirm it appears in purchase history only after demo
   settlement. Open its order number and verify its items and total.
3. Link a second order at the same table to a different profile. Correct
   one link, then archive and restore a profile. Verify both histories.
4. Sign in as a waiter. Check that directory controls are absent and a
   walk-in order works. Check the customer QR view for profile details.
5. On an Android device, check the picker and history in portrait mode with
   the keyboard open. Print a demo receipt and kitchen ticket with a distinct
   operational name. Confirm neither includes details from the private profile.

Shop-specific payment options remain in the [deferred backlog](PAYMENT_BACKLOG.md).
