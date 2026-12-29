# Phase 27 · Product photos and bulk editing

## Using the catalog

Sign in as an administrator. Open the menu or product catalog in grid or list
view. Search by name, product code, barcode or SKU. Combine a category and
stock filter with **More filters** to find missing images, barcodes or SKUs,
limit prices or show variants. Price bounds are inclusive. Missing fields
are combined, so checking both image and barcode finds items missing both.

1. Check individual items or **Select visible**. Changing filters clears the
   selection. Only visible items enter a batch.
2. Choose **Bulk actions**, select one action and enter its settings.
3. Choose **Preview changes**. Review the before and after values. Use **Back**
   to revise. No catalog writes or image uploads occur at this step.
4. Select **Apply changes**. The confirmation shows changed and unchanged
   counts. **Staff activity → Bulk catalog changes** shows who made the
   change, the operation, the item count and the batch reference.

A batch edits up to 500 items. Any blocked row stops the entire batch.
If another administrator changes an item during review, reload the catalog
and review again. After a lost response, retry in the same dialog to get
the original result. Check staff activity before starting a new price
adjustment if the dialog has already closed.

## What each action does

| Action | Behavior |
| --- | --- |
| Adjust prices | Increase or decrease by a fixed shop-currency amount or a percentage. The server rounds the final amount once, half up to two decimals. Prices must stay between 0.01 and 99,999,999.99. Existing orders retain their sold prices. |
| Move to category | Set the primary category to an active category. |
| Change availability | Sold-out tracked products cannot be enabled. Linked daily item options follow availability. |
| Change kitchen routing | Set whether future sales go to the kitchen. Existing tickets keep their routing. |
| Enable stock tracking | Only untracked items receive the entered count and restock target. Zero makes them unavailable. Existing counts are left alone. |
| Disable stock tracking | Clears the count and target. Stock movement history retains the previous count. Variants require tracking. |
| Archive | Hide items from ordering and daily specials while preserving their data, photos, stock and daily links. |
| Restore | Open **More filters → Catalog → Archived**. Select rows and choose **Restore selected**. Check for inactive categories or size and color combinations already in use. |

Open orders and pending purchase quantities block archiving and disabling
tracking. Use stocktakes for changes to counts already being tracked. The
existing individual **Delete** action for a daily item still removes its
linked option. Use **Bulk actions → Archive** to keep the link.

## Uploading photos

Select products and choose **Upload photos by SKU**. Upload up to 20 photos
per batch, one per SKU. Each item has one catalog photo. A file named
`DEMO-TRAIL-38.jpg` targets the SKU `DEMO-TRAIL-38`. Matching ignores case
and keeps internal periods and leading zeros. Duplicate or unmatched files
block the batch. Items without matching files stay unchanged.

Use PNG, JPEG or WebP up to 5 MB each. Supported browsers downscale large
JPEGs to a maximum side of 1,280 pixels when the result is smaller. PNG
and WebP files retain transparency and animation. Preview shows current
and proposed images. For products without a SKU or with a slash in the SKU,
use the individual **Edit** screen to add a photo.

**Remove photos** clears the photo links and restores the neutral placeholder.
Older files remain on disk because other products or branding can use them.
New files from rejected or repeated requests are discarded. Deployments with
a smaller request limit may need smaller photo batches.

## Rollout and API

Update the API before the web or Android client. No migration, dependencies,
credentials or shop settings are needed. Payment processing is unchanged.

- Admin `GET /api/v1/menu/admin?includeArchived=true` includes inactive rows
  for the restoration view. Default admin and public reads remain active-only.
- Admin `POST /api/v1/catalog/bulk/preview` receives item IDs with their
  `updatedAt` timestamps and one action. The server validates the current
  rows and returns a signed review valid for 15 minutes when changes are safe.
- Admin `POST /api/v1/catalog/bulk/apply` receives `input` and `preview`.
  Photo uploads use multipart fields `review` (the same JSON) and `images`
  in reviewed filename order. The server checks SKU mapping, filenames,
  file type and image signatures. It generates unique storage names.
- The server locks the shop, rechecks the plan, checks the version on each
  write and saves item changes, stock movements and the activity record in
  one transaction. Replaying a committed review returns its saved count.
  Updates refresh the menu cache and connected clients.

## Manual demo checks

1. In the local demo, import the [Phase 26 sample](examples/catalog-demo.csv)
   once if the two shoe SKUs are missing. Search for `DEMO-TRAIL`, select
   both and preview a 5% increase. Check 890.00 becomes 934.50. Go back and
   confirm the original prices remain.
2. On Android in portrait, choose two photos named `DEMO-TRAIL-38.jpg` and
   `DEMO-TRAIL-39.jpg`. Check mapping, preview and apply. Reopen the catalog,
   remove one photo and verify **Missing image** finds it.
3. Preview changes in two tabs. Save in one. Confirm the other asks for
   a reload. Archive both shoes, restore them and check the original counts
   and the unavailable size. Check staff activity for each saved batch.
4. On a dedicated demo printer, route the in-stock shoe away from the kitchen
   and the sample tea to the kitchen. Place an order with both. Check that
   only tea prints in the kitchen and both lines appear on the receipt.
