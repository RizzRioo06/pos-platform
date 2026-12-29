# Phase 16 · Staff permissions and activity

Admins can open [Staff activity in the fictional demo](http://localhost:5175/admin/staff-activity)
under Business. Expand **Staff accounts and permissions** to review the current
roster. Select an account to see actions performed by that person. The short ID
distinguishes staff who share a name. Use **Account settings** to create a waiter.

## Access and accountability

- Waiters retain order entry, order changes, payment confirmation and kitchen
  workflows. Admins also manage stock, returns, staff accounts and shop settings.
- The new page and the API both require admin access. The API uses the existing
  authentication and role middleware. Creating a waiter always assigns the waiter
  role, including when the request contains an extra role field.
- Creating a waiter, updating a profile and changing a password now record the
  actor, target account and operation in the same transaction as the change.
  These events contain no password, email or profile snapshot. Failed changes
  never appear as completed actions.
- Names and roles are resolved from current accounts. An event with a missing
  account is marked as former or unknown staff. **Unattributed** means the event
  has no staff ID, which can include customer orders. The history only covers
  operations that write audit events. It does not track attendance or all sign-ins.

This release keeps the existing two roles, access rules and session behavior.
There is no role editor, account suspension or remote agency access.

## Reviewing events

Filter on staff member, area or inclusive shop dates. The time zone above the
list comes from the deployment. **Older** and **Newer** navigate 30 events at a
time in descending timestamp and ID order. **Refresh** starts at the newest
matching event. The reference on each event is the affected record's ID. Order
and product-stock entries link to the corresponding detail or movement view.

The admin endpoint is `GET /api/v1/staff-activity`. Optional filters are
`actorId` (staff UUID or `unattributed`), `area`, `start`, `end` and `cursor`.
It returns names, IDs and current roles, area labels, time zone, event metadata
and a next cursor. Raw event details, credentials and customer notes are excluded.
The response is private and uses `no-store`. This phase uses the existing
`AuditEvent` table. Deploy the API before the new staff page.

## Manual checks

1. In the local fictional demo, create a uniquely named waiter. Open **Staff
   activity**, choose **Staff accounts** and confirm the admin is the actor and
   the new waiter is the target. Check that the roster shows the waiter role.
2. Sign in as the new waiter in another window. Confirm the history page is
   unavailable, then create a fictional order. Return to the admin window, select
   that waiter and filter on **Orders** and the shop date. Confirm the order ID.
3. Choose a date with no events and clear the filters. If the demo has more than
   30 events, check both page directions. Disconnect and retry after reconnecting.
   Loading failures should show an error instead of an empty history.
