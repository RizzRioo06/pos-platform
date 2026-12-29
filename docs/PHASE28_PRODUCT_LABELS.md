# Phase 28 · Barcodes and product labels

## Print a product label

Open the menu or product catalog as an administrator. Select one or more
active products, then choose **Print labels**. The action is available in
grid and list views. The selection can include sold-out items, so labels can
be prepared before restocking. Printing never changes stock or availability.

1. Choose **Barcode, otherwise SKU**, **Barcode only** or **SKU only**.
   Existing codes work immediately. Choose **Generate missing barcodes**
   if you need a permanent internal code. Review the proposed values and
   select **Save barcodes**. Going back cancels the proposal.
2. Pick paper, product name language and whether to include the price and
   secondary SKU. The text under the bars always shows the actual scan value.
   Missing translations use the English name. Long names and secondary SKUs
   can be shortened on small labels. Check the preview for each variant.
3. Enter quantities per item or use **Set all**. Zero skips an item. Select a
   product row to preview it. Each job supports up to 500 products and 500
   printed copies in total.
4. Choose **Print labels**. Use the browser or Android system print dialog.
   Select the matching paper size, actual size or 100% scale, no margins,
   and disable headers and footers. Save to PDF where the print service
   offers it. Keep the system copy count at one if quantities were set
   in the app.
5. Print one test label first. Confirm its scan on the manual order screen
   before printing the full batch. A keyboard scanner should send Enter
   after the value. A sold-out product remains unavailable for sale.

### Media

| Paper | Layout |
| --- | --- |
| A4 | 3 columns × 8 rows, each label 63.5 × 33.9 mm. Horizontal gap 2.5 mm, left margin 7.25 mm, top margin 12.9 mm. |
| 50 × 30 mm | One label per roll page. |
| 70 × 40 mm | One label per roll page, with more space for longer codes. |

**First slot** on A4 counts left to right, starting at 1 in the upper left.
It skips already used positions on the first sheet only. Check the dimensions
against your sticker stock. Actual support for custom roll sizes and margins
depends on the driver and Android print service. A printer connected only
through the receipt or kitchen print queue needs a system print driver for
this workflow. Labels never enter either order print queue.

### How codes work

- Generated identifiers use `P` followed by ten digits and belong to the shop's
  own catalog. They do not register a product with an external numbering
  authority. Keep manufacturer barcodes when supplied.
- **Bulk actions → Generate missing barcodes** also works without printing.
  To find uncoded items first, use **More filters → Missing barcode**.
  Generation leaves existing barcodes and SKUs alone, including leading zeros.
  Each variant has its own identifier. Active and archived codes reserve both
  the SKU and barcode namespaces.
- Labels use [JsBarcode's Code 128 encoder](https://github.com/lindell/JsBarcode/wiki/CODE128)
  with automatic mode selection and SVG bars. The layout reserves ten blank
  modules on either side, following the [quiet-zone guidance](https://www.gs1uk.org/sites/default/files/inline-files/GS1_General_Specifications.pdf#page=282).
  The layout rejects symbols that would require a bar narrower than 0.25 mm.
  Choose a wider format or a shorter existing code if that happens.
- Shop demo labels include a DEMO marker. No barcode values, product names or
  prices are sent to an online barcode service.

## Rollout and maintenance

Deploy the API first, install the locked frontend dependencies, then update
the web and Android clients. The frontend adds JsBarcode 3.12.3 with its
[MIT notice](../frontend_pos/public/licenses/JsBarcode-MIT.txt). No database
migration, credentials, environment variables or shop settings are required.
The Android document printer accepts three additional media choices while
retaining its original 5 × 8 inch QR default.

The existing admin catalog endpoints accept the new `{ "kind": "barcodes" }`
action. `POST /api/v1/catalog/bulk/preview` proposes stable codes by item ID,
resolves conflicts and signs the result for 15 minutes. The preview writes
nothing. `POST /api/v1/catalog/bulk/apply` checks the review again under the
shop lock and commits the items and one `BARCODES_GENERATED` staff activity
event together. If a competing change invalidates the review, reload and
review again. Retrying the same saved approval returns the prior count.
The client rereads the catalog before printing to detect price, code, name,
availability version or archive changes. Opening a system print dialog does
not confirm that paper was printed.

## Device checks on a dedicated demo

- Import the [fictional sample](examples/catalog-demo.csv) once if needed.
  Select the two shoe variants. Verify the printed codes read `00038001` and
  `00039001`. The first size has stock. The second starts sold out.
- Select the uncoded tea, preview a generated code, cancel, then re-open and
  save. Confirm the saved value survives a reload and scans as the tea.
- On Android, check one A4 sheet and a supported roll size. Verify alignment,
  translated names and scanner input. Test an A4 job starting at slot 24 with
  two copies. The second copy should start a new sheet.
- Check the table QR print dialog still defaults to 5 × 8 inches. Verify that
  printing labels creates no kitchen or customer receipt tickets.
