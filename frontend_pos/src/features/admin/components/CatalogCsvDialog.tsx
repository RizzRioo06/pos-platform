import { useEffect, useState } from "react";
import {
  getCatalogFormat,
  importCatalog,
  previewCatalog,
  type CatalogFormat,
  type CatalogPreview,
  type CatalogResult,
} from "../../../api/catalogCsvApi";
import { listMenuAdmin } from "../../../api/menuApi";
import { listTrackedProducts } from "../../../api/productStockApi";
import { deployment } from "../../../config/runtime";
import { Button } from "../../../shared/ui/Button";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { Checkbox } from "../../../shared/ui/Fields";
import { useAuthStore } from "../../../stores/authStore";
import { getErrorMessage } from "../../../utils/errors";
import { saveBlobAsFile } from "../../../utils/fileDownload";
import { formatCurrency } from "../../../utils/format";
import { catalogCsv, inventoryCsv, issuesCsv, readCatalogFile } from "../lib/catalogCsv";

type Props = { onImported: () => Promise<void> };
export function CatalogCsvTools({ onImported }: Props) {
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  const [open, setOpen] = useState(false);
  if (!isAdmin) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Import / export
      </Button>
      {open && <CatalogCsvDialog onImported={onImported} onClose={() => setOpen(false)} />}
    </>
  );
}

function CatalogCsvDialog({ onImported, onClose }: Props & { onClose: () => void }) {
  const [format, setFormat] = useState<CatalogFormat>();
  const [file, setFile] = useState<File>();
  const [createCategories, setCreateCategories] = useState(false);
  const [review, setReview] = useState<{ csv: string; plan: CatalogPreview }>();
  const [result, setResult] = useState<CatalogResult>();
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const busy = !!working;

  useEffect(() => {
    let active = true;
    getCatalogFormat()
      .then((value) => {
        if (active) setFormat(value);
      })
      .catch((err) => {
        if (active)
          setError(
            getErrorMessage(err, "Unable to load the CSV format. Close and reopen to retry."),
          );
      });
    return () => {
      active = false;
    };
  }, []);

  function resetPreview() {
    setReview(undefined);
    setError("");
  }

  async function run(action: string, task: () => Promise<void>) {
    setWorking(action);
    setError("");
    try {
      await task();
    } catch (err) {
      setError(getErrorMessage(err, "Unable to finish this step. Please try again."));
    } finally {
      setWorking("");
    }
  }

  function download(name: string, generate: () => Promise<string> | string) {
    return run(name, async () => {
      const csv = await generate();
      const filename = (deployment.demoMode ? "DEMO_" : "") + name + ".csv";
      await saveBlobAsFile(new Blob([csv], { type: "text/csv" }), filename);
    });
  }

  function preview() {
    if (!file || !format) return;
    resetPreview();
    return run("preview", async () => {
      const csv = await readCatalogFile(file, format);
      const plan = await previewCatalog({ csv, createCategories });
      setReview({ csv, plan });
    });
  }

  function save() {
    const token = review?.plan.preview;
    if (!review || !token) return;
    return run("import", async () => {
      try {
        const saved = await importCatalog({ csv: review.csv, createCategories }, token);
        setResult(saved);
        setReview(undefined);
      } catch (err) {
        // A lost response can be retried with the same token. A stale preview cannot.
        if ((err as { response?: { status: number } })?.response?.status === 409)
          setReview(undefined);
        throw err;
      }
      await onImported();
    });
  }

  return (
    <DialogFrame
      open
      title="Catalog CSV"
      className="max-w-2xl"
      busy={busy}
      onClose={onClose}
      description="Add new items in bulk. Existing prices, stock and products stay unchanged."
      footer={
        <>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {result ? "Done" : "Close"}
          </Button>
          {!result &&
            (review?.plan.preview ? (
              <Button busy={working === "import"} disabled={busy} onClick={save}>
                Import {review.plan.total} {review.plan.total === 1 ? "item" : "items"}
              </Button>
            ) : (
              <Button busy={working === "preview"} disabled={busy || !file} onClick={preview}>
                Preview file
              </Button>
            ))}
        </>
      }
    >
      <div className="space-y-4 text-sm [overflow-wrap:anywhere]">
        {result ? (
          <div role="status">
            <h3 className="font-semibold">
              {result.duplicate ? "Already imported" : "Import complete"}
            </h3>
            <p>
              Items added {result.summary.items} · Stock tracked {result.summary.tracked} ·
              Categories added {result.summary.categories}
            </p>
          </div>
        ) : format ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                busy={working === "catalog-template"}
                onClick={() => download("catalog-template", () => catalogCsv(format))}
              >
                Download template
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                busy={working === "catalog"}
                onClick={() =>
                  download("catalog", async () => catalogCsv(format, await listMenuAdmin()))
                }
              >
                Export catalog
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                busy={working === "inventory"}
                onClick={() =>
                  download("inventory", async () => inventoryCsv(await listTrackedProducts()))
                }
              >
                Export inventory
              </Button>
            </div>
            <p className="text-muted-foreground">
              Catalog exports include basic fields for all active items. Inventory exports show
              tracked stock and incoming units.
            </p>
            <section className="space-y-2 border-t border-border pt-3">
              <label className="block font-medium" htmlFor="catalog-upload">
                Choose a UTF-8 CSV · Up to {format.maxRows} items and {format.maxBytes / 1024} KiB
              </label>
              <input
                id="catalog-upload"
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                className="block w-full min-w-0 rounded-lg border border-border p-2"
                onChange={(event) => {
                  resetPreview();
                  setFile(event.currentTarget.files?.[0]);
                }}
              />
              <details className="text-muted-foreground">
                <summary className="cursor-pointer font-medium text-foreground">
                  How to fill in the template
                </summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>Required fields are {format.required.join(", ")}.</li>
                  <li>
                    Use true for kitchen tickets or false to skip the kitchen. Keep SKUs and
                    barcodes as text to preserve leading zeros.
                  </li>
                  <li>
                    Leave stock blank for untracked items. Zero means sold out. Use initialStock for
                    the restock target.
                  </li>
                  <li>
                    Each variant needs a shared productCode, a unique SKU, stock and a size or
                    color.
                  </li>
                  <li>Add images, add-ons and options separately after import.</li>
                </ul>
              </details>
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={createCategories}
                  disabled={busy}
                  onChange={(event) => {
                    resetPreview();
                    setCreateCategories(event.currentTarget.checked);
                  }}
                />
                Create missing categories
              </label>
            </section>
            {review && (
              <Preview
                plan={review.plan}
                busy={busy}
                downloadIssues={() =>
                  download("catalog-errors", () => issuesCsv(review.plan.issues))
                }
              />
            )}
          </>
        ) : (
          !error && <p role="status">Loading CSV format…</p>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    </DialogFrame>
  );
}

function Preview({
  plan,
  busy,
  downloadIssues,
}: {
  plan: CatalogPreview;
  busy: boolean;
  downloadIssues: () => void;
}) {
  const [page, setPage] = useState(0);
  const size = 10;
  const start = page * size;
  const count = plan.issues.length || plan.rows.length;
  return (
    <section className="space-y-2 rounded-lg border border-border p-3">
      {plan.issues.length ? (
        <>
          <p role="alert" className="font-medium text-destructive">
            Fix {plan.issues.length} of {plan.total} rows and choose the corrected file. Nothing was
            saved.
          </p>
          <Button size="sm" variant="outline" disabled={busy} onClick={downloadIssues}>
            Download errors
          </Button>
          {plan.issues.slice(start, start + size).map((issue) => (
            <p key={issue.line}>
              <strong>Line {issue.line}</strong> · {issue.errors.join(" ")}
            </p>
          ))}
        </>
      ) : (
        <>
          <p role="status" className="font-semibold">
            Ready to add {plan.total} · Stock tracked{" "}
            {plan.rows.filter((row) => row.stock !== null).length}
          </p>
          {!!plan.newCategories.length && <p>New categories · {plan.newCategories.join(", ")}</p>}
          {plan.rows.slice(start, start + size).map((row) => (
            <div key={row.line} className="border-t border-border pt-2">
              <div className="flex flex-wrap justify-between gap-x-3 font-medium">
                <span>
                  {row.line} · {row.name}
                </span>
                <span>{formatCurrency(row.price)}</span>
              </div>
              <p>
                {[
                  row.category,
                  row.productCode && "Group " + row.productCode,
                  row.sku && "SKU " + row.sku,
                  row.barcode && "Barcode " + row.barcode,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="text-muted-foreground">
                {row.stock === null
                  ? "Untracked"
                  : "Stock " + row.stock + " · Target " + row.initialStock}{" "}
                · {row.isAvailable ? "Available" : "Unavailable"} ·{" "}
                {row.sendToKitchen ? "Kitchen" : "No kitchen"}
                {row.boxFee !== null && " · Box fee " + formatCurrency(row.boxFee)}
              </p>
            </div>
          ))}
        </>
      )}
      {count > size && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !page}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span>
            {start + 1}–{Math.min(start + size, count)} of {count}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || start + size >= count}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
