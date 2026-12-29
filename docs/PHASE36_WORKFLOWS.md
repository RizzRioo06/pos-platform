# Phases 36B–36F · Choosing a shop workflow

Open **Settings → Ordering → Ordering defaults** as an administrator.
Choose a suggestion, adjust individual choices, read **Review changes** and
select **Save defaults**. The suggested values apply to the draft only.
Staff keep the current workflow until you save.

| Suggestion | New staff order | Table orders | Automatic kitchen | New item form |
| --- | --- | --- | --- | --- |
| Table restaurant | Dine-in | On | On | Prepared |
| Counter café | Takeaway | Off | On | Prepared |
| Retail | Counter sale | Off | Off | Stocked |
| Mixed café and retail | Takeaway | On | On | Prepared |

**Custom choices.** Edit any combination directly. After trying a suggestion,
**Return to custom choices** brings back the four choices from before the
first suggestion. Hours, box and delivery fees, payment methods and receipt
selection remain as drafted. **Discard** restores all saved values. To
deliberately replace every field, open **Replace all ordering defaults** and
choose the older Table service or Counter service preset.

**Catalog.** The stocked product default starts a new item with tracking on,
preparation off and packaging off. Enter a SKU and quantity for each sellable
variant. Change the individual form when needed. In a mixed shop, choose
**Use product settings** for merchandise. Check existing products separately.
Switching a workflow leaves prices, classifications, stock, previous orders,
returns, table codes and ongoing kitchen work unchanged.

**Staff tools.** Kitchen and Tables appear independently in daily actions
when enabled. Other permitted tools remain reachable under Food service.
Changing public branding affects presentation and catalog names. The register
uses **New sale** and **Counter sale** when both tables and automatic tickets
are off. Historical counter sales and takeaway orders share the existing
TAKEAWAY value and are grouped together. Only admins fetch ingredient alerts.
Shortcuts refresh after a save and when another browser window regains focus.

**Recovery.** One previous ordering revision is available to admins after a
changed save. Open **Preview previous settings**, review the differences and
save to restore. Discard current unsaved edits first. Reload if another admin
has changed the version. Restoring goes through the same permission, version,
split-bill and tender checks as any other save. A no-op save preserves the
previous revision. History begins with the first changed save after upgrading.

## Upgrade and API

Follow the [local upgrade steps](PHASE35_READINESS.md#upgrade-an-existing-local-demo).
The [additive migration](../backend_pos/prisma/migrations/20261229000300_ordering_suggestions/migration.sql)
adds `ShopSettings.stockedProductDefault` (false on existing rows) and
`ShopSettings.previousOrdering` (nullable JSONB). Existing counter shops can
enable the new item preference separately. No seed, new role, secret or
industry identifier is required.

- Staff GET `/api/v1/settings/ordering` retains both full presets and adds
  four suggestions. The admin response also includes the validated previous
  ordering values when available. The snapshot contains only ordering fields
  and the previous version. Public shop and receipt reads exclude it.
- Admin PATCH accepts the optional new boolean. Older clients that omit it
  keep the saved choice. The server captures the prior values inside the
  ordering transaction. It rejects client-supplied snapshots. Activity history
  retains changed field names and the new version.
- The web client uses the existing server presets when suggestions are absent.
  Receipt devices, kitchen screen versus paper, Stripe test credentials,
  provider eligibility and split payment rules keep their independent settings.

## Additional hands-on checks

Use the [fictional demo](DEMO_LOCAL.md) after the [Phase 35 tests](PHASE35_MANUAL.md).
Record original settings first. Finish open split bills before changing tenders.

- [ ] **21 · Draft safety.** Set unsaved overnight hours and cash only. Try
  Counter café, Mixed café and retail, then Retail. Verify the hours, fees,
  receipt preference and payment choices stay intact. Discard and confirm
  the saved settings are back.
- [ ] **22 · Staff tools.** Save Counter café. Verify Kitchen is prominent
  and Tables remains under Food service. Save Retail and open a new product.
  Confirm tracking is on and preparation is off. Cancel the new item. Check
  the waiter sees no ingredient bell. Keep the same public brand throughout.
- [ ] **23 · Recovery.** Reload as admin. Preview the previous workflow,
  discard, then preview and save. Confirm Counter café returns. In a second
  admin tab try saving an older draft. Expect a conflict. Reload and manually
  restore your original choices. Only one previous revision is retained.
