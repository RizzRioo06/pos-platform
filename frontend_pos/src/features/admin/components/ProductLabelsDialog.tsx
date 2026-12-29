import { useMemo, useState } from "react";
import { applyBulk, previewBulk, type BulkInput, type BulkPlan } from "../../../api/catalogBulkApi";
import { listMenuAdmin } from "../../../api/menuApi";
import { deployment } from "../../../config/runtime";
import { Button } from "../../../shared/ui/Button";
import { Checkbox, Input, Select } from "../../../shared/ui/Fields";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import type { MenuItem } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";
import { maxItems } from "../lib/catalogBulk";
import {
  labelDocument,
  labelMedia,
  labelPreview,
  labelRows,
  labelSummary,
  labelsCurrent,
  maxLabels,
  perPage,
  type LabelOptions,
} from "../lib/productLabels";
import { printProductLabels } from "../lib/printProductLabels";
import { ReviewRows } from "./CatalogBulkDialog";

interface Props {
  selected: MenuItem[];
  language: string;
  onClose: () => void;
  onCatalog: (items: MenuItem[]) => void;
}

export function ProductLabelsDialog({ selected, language, onClose, onCatalog }: Props) {
  const [items, setItems] = useState(selected);
  const [options, setOptions] = useState<LabelOptions>({
    media: "labelsA4",
    first: 1,
    source: "auto",
    price: true,
    sku: true,
    demo: deployment.demoMode,
    language: language === "MM" ? "nameMy" : language === "TH" ? "nameTh" : "nameEn",
  });
  const [copies, setCopies] = useState<Record<string, string>>({});
  const [each, setEach] = useState("1");
  const [focus, setFocus] = useState(0);
  const [page, setPage] = useState(0);
  const [review, setReview] = useState<{ input: BulkInput; plan: BulkPlan; files: File[] }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [stale, setStale] = useState(false);
  const rows = useMemo(
    () => (items.length > maxItems ? [] : labelRows(items, copies, options)),
    [items, copies, options],
  );
  const missing = rows
    .filter((row) => !row.item.barcode && Number(row.copies) > 0)
    .map((row) => row.item);
  const summary = labelSummary(rows, options);
  const format = labelMedia[options.media];
  const size = 8,
    start = page * size;
  const preview = rows[focus];
  const full = items.length > maxItems;

  function update(patch: Partial<LabelOptions>) {
    setMessage("");
    setError("");
    setOptions({ ...options, ...patch });
  }
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await task();
    } catch (err) {
      if ((err as { response?: { status?: number } })?.response?.status === 409) setStale(true);
      setError(getErrorMessage(err, "Could not complete this action."));
    } finally {
      setBusy(false);
    }
  }
  async function generate() {
    const input: BulkInput = {
      action: { kind: "barcodes" },
      items: missing.map(({ id, updatedAt }) => {
        if (!updatedAt) throw Error("Reload the catalog before generating codes.");
        return { id, updatedAt };
      }),
    };
    setReview({ input, plan: await previewBulk(input), files: [] });
  }
  function refresh(latest: MenuItem[]) {
    onCatalog(latest);
    const byId = new Map(latest.filter((i) => i.isActive !== false).map((i) => [i.id, i]));
    const fresh = items.flatMap((item) => byId.get(item.id) ?? []);
    if (fresh.length !== items.length) {
      onClose();
      return;
    }
    setItems(fresh);
    setStale(false);
    setReview(undefined);
  }
  async function save() {
    if (!review?.plan.preview) return;
    const result = await applyBulk(review.input, review.plan.preview, []);
    setMessage((result.duplicate ? "Already saved" : "Barcodes saved") + " · " + result.count);
    // Keep the signed review on screen if refreshing fails so retry stays idempotent.
    refresh(await listMenuAdmin(true));
    setOptions({ ...options, source: "auto" });
  }
  async function print() {
    const latest = await listMenuAdmin(true);
    if (!labelsCurrent(rows, latest)) {
      setStale(true);
      throw Error("A selected item changed. Reload and review the labels before printing.");
    }
    await printProductLabels(labelDocument(rows, options), options.media);
    setMessage("Print dialog opened. Check the paper size and scale before printing.");
  }
  return (
    <DialogFrame
      open
      title={review ? "Review new barcodes" : "Product labels"}
      onClose={onClose}
      busy={busy}
      className="max-w-3xl"
      description={
        review
          ? "Only missing barcodes will be saved. These codes are for use within this shop."
          : "Code 128 · Choose a paper size and check the preview before printing."
      }
      footer={
        <>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (!review || stale) onClose();
              else {
                setReview(undefined);
                setError("");
                setMessage("");
              }
            }}
          >
            {review && !stale ? "Back" : "Close"}
          </Button>
          {stale ? (
            <Button busy={busy} onClick={() => run(async () => refresh(await listMenuAdmin(true)))}>
              Reload catalog
            </Button>
          ) : review ? (
            <Button busy={busy} disabled={!review.plan.preview} onClick={() => run(save)}>
              Save barcodes
            </Button>
          ) : (
            <Button busy={busy} disabled={!!summary.issue || full} onClick={() => run(print)}>
              Print labels
            </Button>
          )}
        </>
      }
    >
      <fieldset disabled={busy || stale} className="min-w-0 space-y-4 text-sm">
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="font-medium">
            {message}
          </p>
        )}
        {review ? (
          <ReviewRows review={review} selected={missing} />
        ) : full ? (
          <p role="alert">Select up to {maxItems} products per batch.</p>
        ) : (
          <>
            {!!missing.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-3">
                <span>
                  {missing.length} {missing.length === 1 ? "item needs" : "items need"} a barcode to
                  print without a SKU.
                </span>
                <Button size="sm" variant="outline" onClick={() => run(generate)}>
                  Generate missing barcodes
                </Button>
              </div>
            )}
            <div className="grid items-start gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="block">
                  Label size
                  <Select
                    value={options.media}
                    onChange={(e) =>
                      update({ media: e.target.value as LabelOptions["media"], first: 1 })
                    }
                  >
                    {Object.entries(labelMedia).map(([key, v]) => (
                      <option key={key} value={key}>
                        {v.title}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="block">
                  Scan code
                  <Select
                    value={options.source}
                    onChange={(e) => update({ source: e.target.value as LabelOptions["source"] })}
                  >
                    <option value="auto">Barcode, otherwise SKU</option>
                    <option value="barcode">Barcode only</option>
                    <option value="sku">SKU only</option>
                  </Select>
                </label>
                <div className="flex flex-wrap gap-2">
                  <label className="grow">
                    Product name
                    <Select
                      value={options.language}
                      onChange={(e) =>
                        update({ language: e.target.value as LabelOptions["language"] })
                      }
                    >
                      <option value="nameEn">English</option>
                      <option value="nameMy">Myanmar</option>
                      <option value="nameTh">Thai</option>
                    </Select>
                  </label>
                  {options.media === "labelsA4" && (
                    <label>
                      First slot
                      <Select
                        value={options.first}
                        onChange={(e) => update({ first: Number(e.target.value) })}
                      >
                        {Array.from({ length: perPage(options.media) }, (_, i) => (
                          <option key={i}>{i + 1}</option>
                        ))}
                      </Select>
                    </label>
                  )}
                </div>
                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={options.price}
                      onChange={(e) => update({ price: e.target.checked })}
                    />
                    Price
                  </label>
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={options.sku}
                      onChange={(e) => update({ sku: e.target.checked })}
                    />
                    Show SKU
                  </label>
                </div>
              </div>
              <div className="space-y-2">
                <p className="font-medium">Label preview</p>
                <div className="grid min-h-40 place-items-center overflow-auto rounded-lg border border-border bg-muted p-2">
                  {preview?.html ? (
                    <iframe
                      sandbox=""
                      title="Label preview"
                      className="border-0 bg-white shadow-sm"
                      style={{ width: format.width + "mm", height: format.height + "mm" }}
                      srcDoc={labelPreview(preview, options)}
                    />
                  ) : (
                    <p className="text-center">{preview?.issue || "This item will be skipped."}</p>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Print at 100% scale with no margins or headers. Check one label with your scanner
                  first.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <p className="font-medium">Copies per item · 0 skips a label</p>
              <div className="flex items-center gap-2">
                <Input
                  className="w-20"
                  inputMode="numeric"
                  aria-label="Copies for all"
                  value={each}
                  onChange={(e) => setEach(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!/^\d+$/.test(each) || Number(each) > maxLabels}
                  onClick={() =>
                    setCopies(Object.fromEntries(items.map((item) => [item.id, each])))
                  }
                >
                  Set all
                </Button>
              </div>
            </div>
            <div className="divide-y divide-border">
              {rows
                .slice(start, start + size)
                .map(({ item, code, copies: count, issue }, index) => (
                  <div key={item.id} className="flex items-center gap-3 py-2">
                    <button
                      type="button"
                      aria-pressed={focus === start + index}
                      className="min-w-0 flex-1 rounded-lg p-2 text-left [overflow-wrap:anywhere] hover:bg-muted aria-pressed:bg-primary/10"
                      onClick={() => setFocus(start + index)}
                    >
                      <span className="block font-medium">
                        {item[options.language] || item.nameEn}
                      </span>
                      {issue ? (
                        <span className="text-xs text-destructive">{issue}</span>
                      ) : (
                        <span className="font-mono text-xs text-muted-foreground">
                          {Number(count) ? code : "Skipped"}
                        </span>
                      )}
                    </button>
                    <Input
                      aria-label={"Copies for " + item.nameEn}
                      inputMode="numeric"
                      value={count}
                      className="w-20"
                      onFocus={() => setFocus(start + index)}
                      onChange={(e) => setCopies({ ...copies, [item.id]: e.target.value })}
                    />
                  </div>
                ))}
            </div>
            {items.length > size && (
              <div className="flex items-center justify-between gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!page}
                  onClick={() => {
                    setPage(page - 1);
                    setFocus(start - size);
                  }}
                >
                  Previous
                </Button>
                <span>
                  {start + 1}–{Math.min(start + size, items.length)} of {items.length}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={start + size >= items.length}
                  onClick={() => {
                    setPage(page + 1);
                    setFocus(start + size);
                  }}
                >
                  Next
                </Button>
              </div>
            )}
            {summary.issue ? (
              <p role="alert" className="text-destructive">
                {summary.issue}
              </p>
            ) : (
              <p role="status" className="font-medium">
                {summary.total} {summary.total === 1 ? "label" : "labels"} · {summary.pages}{" "}
                {options.media === "labelsA4" ? "sheet" : "roll page"}
                {summary.pages !== 1 && "s"}
              </p>
            )}
          </>
        )}
      </fieldset>
    </DialogFrame>
  );
}
