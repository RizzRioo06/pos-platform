import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { applyBulk, previewBulk, type BulkPlan, type BulkInput } from "../../../api/catalogBulkApi";
import { API_BASE_URL } from "../../../api/client";
import { IMAGE_ACCEPT, IMAGE_GUIDANCE } from "../../../shared/imageUpload";
import { Button } from "../../../shared/ui/Button";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { Input, Select } from "../../../shared/ui/Fields";
import { ImageWithFallback } from "../../../shared/ui/ImageWithFallback";
import type { MenuItem, Category } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";
import { CURRENCY_CODE } from "../../../utils/format";
import {
  actionLabels,
  buildBulkInput,
  hasPhotoSku,
  maxPhotos,
  type BulkDraft,
} from "../lib/catalogBulk";

type Review = { input: BulkInput; plan: BulkPlan; files: File[] };
interface Props {
  archive?: boolean;
  selected: MenuItem[];
  categories: Category[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

function Photo({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const source = URL.createObjectURL(file);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  return url ? (
    <img src={url} alt={file.name} className="size-16 rounded-lg object-contain" />
  ) : null;
}

export function ReviewRows({ review, selected }: { review: Review; selected: MenuItem[] }) {
  const { plan, files, input } = review;
  const [page, setPage] = useState(0);
  const size = 10;
  const start = page * size;
  const issues = plan.rows.filter((row) => row.issue);
  const current = new Map(selected.map((item) => [item.id, item.imageUrl]));
  const images = input.action.kind === "images" || input.action.kind === "removeImages";
  return (
    <section className="space-y-3 text-sm">
      <p className="font-medium">
        {actionLabels[input.action.kind]} {input.action.kind === "price" && " · " + CURRENCY_CODE}
      </p>
      {issues.length ? (
        <div role="alert" className="text-destructive">
          <p>
            Resolve {issues.length} blocked {issues.length === 1 ? "item" : "items"} before
            applying. Nothing was changed.
          </p>
          <p>
            {issues[0].name} · {issues[0].issue}
          </p>
        </div>
      ) : (
        <p role="status">
          {plan.changed} to change · {selected.length - plan.changed} unchanged
        </p>
      )}
      {files.length > 0 && (
        <p className="text-muted-foreground">
          Only matching SKUs receive photos. Existing photos on those items will be replaced.
        </p>
      )}
      {plan.rows.slice(start, start + size).map((row, i) => {
        const url = current.get(row.id);
        return (
          <div
            key={row.id}
            className="space-y-1 border-t border-border pt-2 [overflow-wrap:anywhere]"
          >
            <p className="font-medium">
              {row.name}{" "}
              {row.sku && (
                <span className="font-mono text-xs text-muted-foreground"> · {row.sku}</span>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {images && url && (
                <ImageWithFallback
                  className="size-16 rounded-lg object-contain"
                  src={url.startsWith("/") ? API_BASE_URL + url : url}
                  alt={"Current " + row.name}
                />
              )}
              <span className="text-muted-foreground">{row.before}</span>
              <span aria-hidden>→</span>
              {files[start + i] && <Photo file={files[start + i]} />}
              <span>{row.changed ? row.after : "Unchanged"}</span>
            </div>
            {row.issue && <p className="text-destructive">{row.issue}</p>}
          </div>
        );
      })}
      {plan.rows.length > size && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span>
            {start + 1}–{Math.min(plan.rows.length, start + size)} of {plan.rows.length}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={start + size >= plan.rows.length}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}

function ActionFields({
  selected,
  draft,
  update,
  categories,
}: {
  selected: MenuItem[];
  draft: BulkDraft;
  update: (patch: Partial<BulkDraft>) => void;
  categories: Category[];
}) {
  const { kind } = draft;
  const eligible = kind === "images" ? selected.filter(hasPhotoSku) : [];
  if (kind === "restore")
    return (
      <p>
        Restore these items with their previous prices, photos and availability. Sold-out items stay
        unavailable.
      </p>
    );
  return (
    <>
      <label className="block">
        Action
        <Select
          value={kind}
          onChange={(e) =>
            update({
              kind: e.target.value as BulkDraft["kind"],
              value: "",
              enabled: true,
              files: [],
            })
          }
        >
          {Object.entries(actionLabels)
            .filter(([k]) => k !== "restore")
            .map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
        </Select>
      </label>
      {kind === "price" && (
        <div className="grid grid-cols-2 gap-3">
          <label>
            Direction
            <Select
              value={draft.direction}
              onChange={(e) => update({ direction: e.target.value as BulkDraft["direction"] })}
            >
              <option value="increase">Increase</option>
              <option value="decrease">Decrease</option>
            </Select>
          </label>
          <label>
            Adjustment
            <Select
              value={draft.unit}
              onChange={(e) => update({ unit: e.target.value as BulkDraft["unit"] })}
            >
              <option value="percent">Percentage</option>
              <option value="fixed">Fixed amount</option>
            </Select>
          </label>
          <label className="col-span-2">
            Amount ({draft.unit === "percent" ? "%" : CURRENCY_CODE})
            <Input
              value={draft.value}
              inputMode="decimal"
              onChange={(e) => update({ value: e.target.value })}
            />
          </label>
        </div>
      )}
      {kind === "category" && (
        <label className="block">
          Destination
          <Select value={draft.categoryId} onChange={(e) => update({ categoryId: e.target.value })}>
            <option value="">Choose a category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameEn}
              </option>
            ))}
          </Select>
        </label>
      )}
      {(kind === "availability" || kind === "kitchen") && (
        <label className="block">
          New setting
          <Select
            value={String(draft.enabled)}
            onChange={(e) => update({ enabled: e.target.value === "true" })}
          >
            <option value="true">{kind === "kitchen" ? "Send to kitchen" : "Available"}</option>
            <option value="false">{kind === "kitchen" ? "Skip kitchen" : "Unavailable"}</option>
          </Select>
        </label>
      )}
      {kind === "track" && (
        <>
          <label className="block">
            Opening units per item
            <Input
              value={draft.value}
              inputMode="numeric"
              onChange={(e) => update({ value: e.target.value })}
            />
          </label>
          <p>
            Sets the opening count and restock target for untracked items only. Zero marks them
            unavailable.
          </p>
        </>
      )}
      {kind === "untrack" && (
        <p>
          Disabling tracking clears the current count and restock target. Movement history stays
          available. Variants must stay tracked.
        </p>
      )}
      {kind === "barcodes" && (
        <p>Create internal codes for this shop. Existing barcodes and SKUs stay unchanged.</p>
      )}
      {kind === "archive" && (
        <p>Hide these items from ordering. Restore them later under More filters → Archived.</p>
      )}
      {kind === "removeImages" && (
        <p>Remove photos from these items. Other items using the same files keep their photos.</p>
      )}
      {kind === "images" && (
        <>
          <p>
            {eligible.length} of {selected.length} selected items can match photos by SKU.
          </p>
          {eligible.length < selected.length && (
            <p>
              For items with a missing SKU or a slash in the SKU, open Edit to add a photo or assign
              a filename-safe SKU.
            </p>
          )}
          {eligible.length > 0 && (
            <>
              <p>
                Name each file with the complete SKU, for example{" "}
                <strong className="break-all">{eligible[0].sku}.jpg</strong>.
              </p>
              <label className="block">
                Select up to {maxPhotos} photos
                <input
                  type="file"
                  multiple
                  accept={IMAGE_ACCEPT}
                  className="mt-1 block w-full min-w-0 rounded-lg border border-border p-2"
                  onChange={(e) => update({ files: Array.from(e.target.files ?? []) })}
                />
              </label>
              <p className="text-muted-foreground">
                {IMAGE_GUIDANCE} Large JPEG photos are optimized when supported.
              </p>
              {draft.files.length > 0 && <p>{draft.files.length} files selected</p>}
            </>
          )}
        </>
      )}
    </>
  );
}

export function CatalogBulkDialog({ archive, selected, categories, onClose, onRefresh }: Props) {
  const archived = selected[0]?.isActive === false;
  const [draft, setDraft] = useState<BulkDraft>({
    kind: archived ? "restore" : archive ? "archive" : "price",
    direction: "increase",
    unit: "percent",
    value: "",
    categoryId: "",
    enabled: true,
    files: [],
  });
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  function update(patch: Partial<BulkDraft>) {
    setDraft({ ...draft, ...patch });
    setError("");
  }
  async function proceed() {
    setBusy(true);
    setError("");
    try {
      if (!review) {
        const { input, files } = await buildBulkInput(selected, draft);
        setReview({ input, files, plan: await previewBulk(input) });
      } else if (review.plan.preview) {
        const result = await applyBulk(review.input, review.plan.preview, review.files);
        toast.success(
          (result.duplicate ? "Already applied" : "Catalog updated") +
            " · " +
            result.count +
            " changed · " +
            (selected.length - result.count) +
            " unchanged",
        );
        onClose();
        await onRefresh();
      }
    } catch (err) {
      if ((err as { response?: { status: number } })?.response?.status === 409) setStale(true);
      setError(getErrorMessage(err, "Unable to complete this batch. Please try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogFrame
      open
      busy={busy}
      title={archived ? "Restore items" : "Bulk actions"}
      description={selected.length + " selected · Review changes before saving."}
      className="max-w-xl"
      onClose={onClose}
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
              }
            }}
          >
            {review && !stale ? "Back" : "Cancel"}
          </Button>
          {stale ? (
            <Button
              onClick={() => {
                onClose();
                void onRefresh();
              }}
            >
              Reload catalog
            </Button>
          ) : (
            <Button
              busy={busy}
              disabled={
                review ? !review.plan.preview : draft.kind === "images" && !draft.files.length
              }
              variant={
                review && ["untrack", "archive", "removeImages"].includes(draft.kind)
                  ? "destructive"
                  : "primary"
              }
              onClick={proceed}
            >
              {review ? "Apply changes" : "Preview changes"}
            </Button>
          )}
        </>
      }
    >
      <fieldset disabled={busy} className="min-w-0 space-y-3 text-sm">
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {review ? (
          <ReviewRows review={review} selected={selected} />
        ) : (
          <ActionFields selected={selected} draft={draft} update={update} categories={categories} />
        )}
      </fieldset>
    </DialogFrame>
  );
}
