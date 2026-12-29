# Demo fixture assets

## Current fixtures

`catalogue.json` uses fictional dishes, add-ons and options with original SVG illustrations.
`catalogPacks.json` contains the stationery, coffee shop and shoe shop examples. The SVGs
under `assets/` are repository-native vector drawings. No downloaded artwork was added.
Only the listed pack files are served from the demo sample route. The full restaurant seed
copies its own illustrations into the owned demo upload tree.

## Earlier import and provenance

The original menu relationships inform the full restaurant scenario. The previously reviewed
JPEGs remain archived here. Fresh seeds and the sample importer use none of those photos.
The following notes describe the earlier fixture.

The project owner supplied a curated catalogue export for use as local demo seed data on
December 12, 2026. The raw archive remains outside tracked files, under `.local/demo-import/`.
Its SHA-256 is `051be68bc364ad310a79c6077b3887530daec1e0708c36a4ed5aa4dc954814bb`.

The eight JPEG files here are the selected unbranded dish photos. The three supplied images
with visible client logos were excluded. Existing neutral placeholders cover missing photos.
No client logo, source UUID, original filename, deployment URL or operational database record
is part of this fixture. Photo bytes are preserved; selected embedded EXIF/XMP/IPTC/comment
marker checks found none. Asset reuse follows the project owner's explicit instruction to
use the supplied local menu names/images; the original project license remains preserved.

Catalogue names, translations and customization relationships were curated from the supplied
export. Prices, stock, recipes, inventory costs/movements and history are synthetic. The extra
rice modifier group is synthetic and demonstrates required/default and linked-item behavior.

Public demo accounts are deliberately defined separately in `src/demo/credentials.ts`, and
are never used by normal shop seeding. The import checker has a narrow digest-validated
exception for only the two approved public password fields in that file. All other files,
source-literal checks and secret/history patterns remain subject to the normal scan.
