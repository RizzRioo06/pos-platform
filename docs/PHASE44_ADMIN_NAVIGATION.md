# Phase 44 · Staff navigation and recovery

The existing saved ordering settings determine where shortcuts appear. A change of brand or catalog wording does not change access. The existing route guards and server permissions remain in effect.

| Saved choice | Daily shortcuts | Other tools |
| --- | --- | --- |
| Table ordering | Tables when enabled | Otherwise under Food service |
| Automatic kitchen routing | Kitchen when enabled | Otherwise under Food service |
| Stocked products by default | Product stock for admins when enabled | Otherwise under Stock |
| Stocked products with both table ordering and automatic kitchen routing off | New sale and Product stock for admins. Waiters keep New sale. | Ingredients and Ingredient batches move to Food service for admins. Suppliers, Purchase orders and Staff Consumption stay under Stock. |

**Business → Cash drawer** stays in the same place. An enabled table or kitchen workflow keeps the corresponding shortcut even with a retail brand. Other authorized tools remain available from their groups. The existing disabled Recipes entry remains disabled.

On phones, opening the menu shows the full labels even if the desktop menu was collapsed. The active group opens. The close button, Escape, backdrop and navigation dismiss the menu. Focus returns to the menu button on dismissal. Desktop resizing closes the mobile overlay.

The dashboard counts paid orders by shop day and all open orders across days. Each panel can retry a failed read independently. Orders can be opened from their number with a keyboard. Ingredient reminders distinguish a failed check from an empty list, ignore older responses and close when staff choose Restock.

## Automated checks

[Navigation tests](../frontend_pos/tests/shopProfile.test.mjs) compare authorized links across three catalog presentations, six workflow combinations, two roles and both desktop sidebar states. They also exercise mobile keyboard dismissal, link navigation, delayed reminders and retries. [Dashboard tests](../frontend_pos/tests/dashboard.test.mjs) simulate failed and slow sections. [Drawer](../frontend_pos/tests/cashShifts.test.mjs) and [receipt](../frontend_pos/tests/atomicPayment.test.mjs) checks cover uncertain writes and failed history refreshes.

## Manual acceptance pending

Use the local fictional demo. Record the original settings and restore them afterward.

1. **Desktop and phone.** Collapse the sidebar, narrow the window, open the mobile menu and check the current group. Close with Escape, then reopen and select a link. Rotate or widen with the menu open. Check that navigation and keyboard focus still work and the page behind a mobile menu cannot be tapped.
2. **Admin and waiter.** Repeat with restaurant, retail and mixed settings. Check the shortcuts above. Open a secondary tool directly and from its group. Verify the waiter can reach authorized tools but cannot open administrator pages by entering the URL.
3. **Interrupted reads.** Interrupt a reminder or dashboard request. Check that failure is visible, other panels work and Retry updates the affected panel. On a narrow phone, scroll a long ingredient list, select Restock and check that the list closes.
4. **Money and devices.** Follow the [drawer retry and receipt guidance](PHASE43_BUSINESS_OPERATIONS.md#phase-44-checkpoint) and [two-register and physical printer checks](PHASE43_BUSINESS_OPERATIONS.md#manual-checks-still-pending). Use a test printer and simulated payments. A queued job alone cannot confirm printed output.
