# Phase 26 · Catalog import and export

Sign in as an admin, open the menu or product catalog and select **Import / export**.
The template is empty. To try the workflow in the local demo, use the
[fictional sample](examples/catalog-demo.csv). It contains two sizes of the
same shoe and one drink.

## Add items

1. Download the template. Set code and barcode columns to text in your
   spreadsheet before entering values so leading zeros survive.
2. Save a comma-separated UTF-8 file with a header and up to 500 items
   (512 KiB maximum). Keep the required columns. Optional columns may be
   removed. Use double quotes around commas, quotes or line breaks and
   double any embedded quotes. Blank lines are ignored.
3. Choose the file. Select **Create missing categories** only if you want
   new categories. Category matching uses the English name, ignoring case
   and differences in spacing. Inactive or ambiguous matches need review.
4. Select **Preview file**. Review names, codes, prices, stock, availability,
   box fees, kitchen routing and any new categories. Errors refer to the
   original line where each record starts, including multiline records.
   Download the errors, fix the original file and select it again.
5. Confirm the import. Every row must pass. A changed file or category
   option needs a fresh preview. If the connection drops during confirmation,
   retry in the same dialog to retrieve the previous result safely.

### Column rules

| Column | Meaning |
| --- | --- |
| `category`, `nameEn` | Required. Up to 160 characters each. New categories use the supplied name in all languages. |
| `price` | Required. Positive amount in the shop currency, up to two decimal places. Use a decimal point and omit symbols and thousands separators. |
| `sendToKitchen` | Required. Use `true` for a kitchen ticket or `false` to bypass the kitchen. Boolean fields also accept 1 and 0. |
| `sku`, `barcode` | Text identifiers, uppercased on import. Keep them unique across both fields on other rows, including archived items. Items without either code need a unique name within the category. |
| `productCode`, `variantSize`, `variantColor` | Each variant needs the group code, a unique SKU, a stock quantity and at least one of size or color. The combination must be unique in the group. The register label includes color and size. |
| `stock`, `initialStock` | Whole nonnegative units. Blank stock disables tracking. Zero records an opening balance and marks the item unavailable. The restock target defaults to opening stock. |
| `isAvailable`, `boxFee` | Availability defaults to true unless stock is zero. An empty fee disables packaging charges. A numeric fee enables them. |
| `nameMy`, `nameTh` | Optional translated names, each up to 160 characters. Blank names use the English name. |
| `descriptionEn`, `descriptionMy`, `descriptionTh` | Optional text, up to 2,000 characters per language. |

## Exports and limits

**Export catalog** reads all active items, independent of the current page filters.
It includes the template fields only. Images, recipes, daily schedules, add-ons,
modifiers and purchasing history are outside this format. Recreate these
separately when moving a catalog. Review any daily specials before importing
because each row creates an ordinary item. Split large exports into batches
with a header on each file.

**Export inventory** captures tracked items with quantities, incoming units,
restock suggestions, availability and the last item update. Use it for review.
Use the existing stocktake and receiving screens to change quantities.

Downloads use UTF-8 and a spreadsheet safety prefix for text that looks like
a formula. Review leading apostrophes if transferring such names between shops.
The importer only creates new products. Use the item editor for changes to
existing products. Continue to use database backups for full recovery.

## Rollout and API

Deploy the API before the web app. No migration, additional dependency, shop
setting or environment variable is needed. Existing permissions for individual
item management, stock control and payment workflows are unchanged.

- Admin `GET /api/v1/catalog/csv` supplies columns, required fields and limits.
- Admin `POST /api/v1/catalog/csv/preview` accepts a JSON object with `csv`
  and `createCategories`. It returns line issues or a signed preview valid
  for 15 minutes. The signature binds the file, option, resolved plan,
  administrator, deployment and active demo generation.
- Admin `POST /api/v1/catalog/csv/import` takes the same input plus the
  returned `preview` object. The server validates the signature and repeats
  the catalog checks under the shop lock before saving. A changed plan or
  expired approval returns 409. The transaction creates categories, products,
  opening movements and one staff activity entry together. The entry records
  counts and a batch ID. Uploaded files are never saved. Successful submissions
  return 201. Replaying the same approved request returns 200 with its original
  counts. The client refreshes the catalog after success.
- Downloads reuse the existing menu admin and product stock reads. The app
  creates the files locally and uses the existing browser or Android save flow.

## Manual checks on the local demo

1. Preview the sample with category creation off, then on. Verify the correction
   list, two new categories, two tracked products and one untracked drink.
2. Import once. Check the two opening movements and one **Catalog imports**
   staff activity entry. Confirm the sold-out size is unavailable. Preview
   the file again and verify the duplicates block a second import.
3. Export both files. Confirm the barcodes retain leading zeros in a text
   editor. On Android in portrait, check file selection, scrolling, confirmation
   and saving both downloads.
4. On a dedicated demo printer, enter the in-stock shoe and drink in one
   order. Only the drink should reach the kitchen. Check both labels on the
   customer receipt. No printer protocol or payment changes are required.
