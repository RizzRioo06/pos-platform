# Phase 11 · Default identity and shop branding

Use **Settings → Shop profile** for the name, logo, contacts and receipt text.
Use [Settings → Branding](http://localhost:5175/admin/settings?section=branding) in the local
demo for storefront style, colors, cover and homepage copy. Preview and publish changes
using the [existing workflow](PHASE9C_BRANDING.md). No migration or reseeding is needed.

## What changes

- **Web** uses the product mark when a logo is unavailable. Switching catalogs restores
  the default favicon while the next logo loads. Login and QR ordering always use the
  deployment's own public profile. Failed profile requests leave sign-in available.
- **Staff** can switch between light and dark mode using the moon or sun in the admin
  header. The browser stores the choice per deployment. Staff screens adjust contrast
  without changing saved colors. The public page, preview and receipts stay light.
- **Android** uses the packaged bag and check mark for the launcher and splash screen.
  Install a rebuilt app to see the artwork. A shop logo change affects the web UI
  without replacing the installed launcher icon.
- **Receipts** use the existing shop profile. Browser printing skips a missing logo
  before measuring the paper. Direct printers retain the text header, language settings
  and existing transport behavior. The settings preview shows profile fields only.

## Images and defaults

The product mark and cover paths live in `frontend_pos/src/config/product.ts`.
Product assets, uploaded shop images and fictional catalog entries remain separate.

The upload form accepts non-empty PNG, JPEG and WebP files up to 5 MB before resizing.
Supported browsers scale large JPEGs proportionally to a longest side of 640 px for
logos, 1280 px for items and 1920 px for covers. The upload uses the resized file only
when encoding succeeds and saves bytes. PNG and WebP retain transparency and animation.
Older WebViews can upload the original. Server limits still apply.

## Manual checks

Use the local fictional demo. Record original settings and restore them afterward.

1. Open [login](http://localhost:5175/login) and the homepage. Save a wide logo,
   square cover, receipt message and pale brand color. Reload. Check the name,
   uncropped logo, browser tab, homepage, menu, sidebar and receipt preview. Remove the
   logo and confirm the product mark returns while the receipt stays text-only.
2. Toggle dark mode, reload and open a dialog on a phone-sized screen. Check labels,
   buttons and long names. Visit the storefront and verify it stays light. Try an oversized
   image and check that the existing image remains available.
3. Search for a missing product and clear the filters. Simulate offline mode on a
   catalog request, reconnect and choose **Try again**. A failed request should never
   invite you to create the first item.
4. On a demo Android device, cold-start the rebuilt app and verify the launcher, splash,
   sign-in, sidebar and theme persistence. Check that sign-in works with the keyboard open.
5. Print a fictional transaction using browser preview and a configured physical
   printer. Check the header, footer, demo warning, totals, paper width and cut. Verify
   the kitchen ticket language independently. Repeat browser preview with the logo
   request blocked and check that no broken icon or empty logo gap remains.
