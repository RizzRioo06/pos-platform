# Phase 9C · Branding and shop administration

Open [Branding in the local demo](http://localhost:5175/admin/settings?section=branding)
as an admin. Choose a style, edit the colors, upload a cover and change the headline,
second line, introduction and button. The preview shows the draft. **Publish branding**
saves only changed fields in the current shop. **Discard** drops the draft. **Reset to
style defaults** clears custom colors, cover and text in the draft. It leaves the shop
name and logo alone. A file uploads immediately and becomes the cover only after saving.

The name and logo still live under **Shop profile**. They are shared with QR codes
and receipts. Save those edits independently. The public price switch also saves
independently. Refresh any already-open customer pages after publishing.

## Navigation and responsibilities

| Location | Responsibility |
| --- | --- |
| Daily actions | New order or New sale, Orders and the admin Dashboard. Saved ordering choices promote Kitchen and Tables independently. |
| Catalog, Stock and Business | Expand the relevant group for item setup, inventory, expenses and reports. The existing staff permissions still apply. |
| Food service | Kitchen and Tables when outside daily actions, plus Daily Specials for admins. The existing disabled Recipes entry remains disabled. |
| Settings | Ordering, Shop profile, Branding, Devices & language and Accounts. Expand kitchen settings in Ordering when automatic tickets are off. |
| Future agency portal | Provision isolated deployments, manage reusable templates and trials, and monitor deployment health. Require scoped team identities and audited access before supporting a shop remotely. |

Shop owners retain their settings. No cross-shop access, new roles, subscriptions or
feature limits were introduced. Use separate deployments, databases and uploads for
each real shop. A selectable public catalog is a browsing feature only.

## Technical notes

- Apply `20261227000300_shop_presentation` after Phase 9B and regenerate Prisma
  Client. Release the API before the web client. The migration starts a shop in
  Food & drink when it already has a non-default name, a logo or any menu items.
  Other shops start in General shop. This is a one-time assumption that an admin
  can change. The fictional café fixture explicitly selects Food & drink.
- The [product identity](../frontend_pos/src/config/product.ts) and bundled SVGs
  remain independent of the shop. [Presentation presets](../frontend_pos/src/shared/presentation.ts)
  define labels and colors. [Landing copy](../frontend_pos/src/features/customer/showcaseCopy.ts)
  supplies fallback text. Custom overrides survive preset changes until cleared.
- The existing shop profile API validates preset names, six-digit colors, text lengths
  and uploaded image paths. Public reads expose presentation fields. The receipt
  projection excludes them. A public catalog resolves media against its own shop.
  The QR ordering layout uses the current deployment regardless of catalog selection.
- The preview approximates the responsive homepage. Light brand colors are darkened for
  contrast. Public and admin pages retain their existing routes, including /menu.
  The landing copy is English. The product language picker still selects item translations.
- Retail changes storefront vocabulary and appearance. Existing sales, preparation,
  printing and payment behavior stays intact. Selecting Retail does not switch to
  counter service. Choose a staff order default separately under Ordering. See [Phase 9D](PHASE9D_CATALOG.md)
  for variant inventory, barcode entry and retail returns.


## Acceptance checks

Use the fictional demo only. Note your current settings and restore them afterward.

1. Choose Retail, enter a long headline, change colors and select a square test image.
   Check the draft, switch settings sections and return. Discard and verify the public
   homepage is unchanged. Repeat and publish. Refresh the homepage and catalog on a phone.
2. Edit the logo in Shop profile and save. Check that the cover and text survive. Check
   the public price switch separately. Verify that the displayed product label changes
   across the three styles and that item records and fees stay the same.
3. Check the sidebar as admin and waiter, including collapsed desktop and mobile views.
   Changing only the brand should leave Kitchen and Tables in place. Confirm that the waiter
   cannot access admin settings or reports. Change back to Food & drink.
4. On a test Android device, scan a table QR, add an item and complete a simulated sale.
   Verify one kitchen ticket and the receipt on a test printer. Expect the shop profile
   and correct amounts, with no homepage headline or cover on the receipt.

Automated verification passed with 121 backend and 201 frontend tests, no skips, builds,
lint, import checks and a Prisma schema comparison. The local fictional demo retained
Food & drink after migration. The browser and hardware checks above remain manual.
