import { ReplenishmentPanel } from "../components/ReplenishmentPanel";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { History, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import {
  applyAdjustment,
  listTrackedProducts,
  type AdjustmentKind,
  type TrackedProduct,
} from "../../../api/productStockApi";
import { getErrorMessage } from "../../../utils/errors";
import {
  findProducts,
  productStatus,
  suggestedUnits,
  reviewStock,
  reconcileCounts,
  signedUnits,
  movementNames,
  type CountDraft,
} from "../lib/productStock";
import { MovementHistory } from "../components/MovementHistory";

const input = "min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm";
const secondary =
  "rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
const primary =
  "rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";
const modes = ["COUNT", "DAMAGE", "LOSS"] as const;
const pageSize = 50;

export default function ProductStockPage() {
  const [params, setParams] = useSearchParams();
  const history = params.has("history");
  const itemId = params.get("history") ?? "";
  const [products, setProducts] = useState<TrackedProduct[]>([]);
  const [drafts, setDrafts] = useState<CountDraft[]>([]);
  const hasDraft = drafts.length > 0;
  // Browser history must also respect unsaved physical counts.
  const planning = !history && !hasDraft && params.has("plan");
  const [kind, setKind] = useState<AdjustmentKind>("COUNT");
  const [reference, setReference] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [review, setReview] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [discard, setDiscard] = useState(false);
  const [recount, setRecount] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef(new Map<string, HTMLInputElement>());
  const latestDrafts = useRef<CountDraft[]>([]);
  const reload = () => {
    latestDrafts.current = drafts;
    setReview(false);
    setRefresh((current) => current + 1);
  };
  useEffect(() => {
    if (planning) return;
    let active = true;
    setLoading(true);
    setError("");
    listTrackedProducts()
      .then((rows) => {
        if (!active) return;
        const previous = latestDrafts.current;
        const kept = reconcileCounts(previous, rows);
        setRecount(
          previous.filter((draft) => !kept.includes(draft)).map((draft) => draft.item.nameEn),
        );
        setDrafts(kept);
        setProducts(rows);
        setPage(0);
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err, "Unable to load product stock."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh, planning]);
  const filtered = useMemo(
    () => findProducts(products, search, filter),
    [products, search, filter],
  );
  const entries = drafts.map((draft) => ({ ...draft, ...reviewStock(kind, draft) }));
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const invalid = entries.find((entry) => !entry.valid);
  const valid = entries.length > 0 && !invalid;
  const reviewing = review && drafts.length > 0;
  const shown = reviewing
    ? drafts.map((d) => d.item)
    : filtered.slice(page * pageSize, (page + 1) * pageSize);
  const counts = useMemo(
    () =>
      [
        ["all", "Tracked", products.length],
        ["low", "Low stock", products.filter((row) => productStatus(row) === "low").length],
        ["empty", "Sold out", products.filter((row) => productStatus(row) === "empty").length],
      ] as const,
    [products],
  );

  useEffect(() => {
    if (!hasDraft) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasDraft]);

  function focusQuantity(item: TrackedProduct, list: TrackedProduct[]) {
    setPage(Math.floor(list.findIndex((row) => row.id === item.id) / pageSize));
    requestAnimationFrame(() => quantityRef.current.get(item.id)?.select());
  }

  function change(item: TrackedProduct, value: string) {
    setError("");
    setDiscard(false);
    setDrafts((old) => {
      if (value === "") return old.filter((d) => d.item.id !== item.id);
      if (old.some((d) => d.item.id === item.id))
        return old.map((d) => (d.item.id === item.id ? { ...d, value } : d));
      return [...old, { item, value }];
    });
  }
  const submit = async () => {
    if (!reviewing || !valid || busy) return;
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,63}$/.test(reference.trim())) {
      setError(
        "Use a unique reference of up to 64 letters, digits, dots, hyphens, slashes or underscores. Start with a letter or digit.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await applyAdjustment(
        kind,
        reference.trim(),
        entries.map((entry) => entry.line),
      );
      toast.success(
        result.duplicate
          ? "Adjustment already recorded"
          : "Recorded " + result.count + " stock lines",
      );
      latestDrafts.current = [];
      setDrafts([]);
      setRecount([]);
      setReview(false);
      setSearch("");
      setReference("");
      setRefresh((current) => current + 1);
    } catch (err) {
      setError(
        getErrorMessage(err, "Check movement history before retrying with the same reference."),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 pb-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Product stock</h1>
        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted p-1">
          <button
            disabled={busy}
            aria-pressed={!history && !planning}
            className={
              history || planning
                ? "px-3 py-2 text-sm"
                : "rounded-lg bg-card px-3 py-2 text-sm shadow-sm"
            }
            onClick={() => setParams({})}
          >
            Count & adjust
          </button>
          <button
            disabled={busy || hasDraft}
            aria-pressed={planning}
            title={hasDraft ? "Finish or clear the count before planning" : undefined}
            className={
              !planning
                ? "px-3 py-2 text-sm disabled:opacity-50"
                : "rounded-lg bg-card px-3 py-2 text-sm shadow-sm"
            }
            onClick={() => setParams({ plan: "1" })}
          >
            Planning
          </button>
          <button
            disabled={busy}
            aria-pressed={history}
            className={
              !history ? "px-3 py-2 text-sm" : "rounded-lg bg-card px-3 py-2 text-sm shadow-sm"
            }
            onClick={() => setParams({ history: "" })}
          >
            Movements
          </button>
        </div>
      </header>
      {planning ? (
        <ReplenishmentPanel />
      ) : history ? (
        <MovementHistory itemId={itemId} clearItem={() => setParams({ history: "" })} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {counts.map(([key, label, value]) => (
              <button
                key={key}
                disabled={reviewing || busy}
                aria-pressed={filter === key}
                className={filter === key ? primary : secondary}
                onClick={() => {
                  setFilter(key);
                  setPage(0);
                }}
              >
                {label} · {value}
              </button>
            ))}
            <button className={secondary + " ml-auto"} disabled={loading || busy} onClick={reload}>
              <RefreshCw size={15} className="mr-1 inline" />
              Refresh
            </button>
          </div>
          <section className="space-y-4 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-semibold">
                  {reviewing
                    ? "Review " + movementNames[kind].toLowerCase()
                    : "Record a stock change"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {reviewing
                    ? "Check every line below, including any hidden by search."
                    : kind === "COUNT"
                      ? "Enter the physical count. Leave unchecked items blank."
                      : "Enter units to remove. Stock cannot fall below zero."}
                </p>
              </div>
              {!reviewing && (
                <select
                  aria-label="Change type"
                  className={input}
                  disabled={drafts.length > 0 || busy}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as AdjustmentKind)}
                >
                  {modes.map((m) => (
                    <option value={m} key={m}>
                      {movementNames[m]}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {!reviewing && (
              <input
                ref={searchRef}
                placeholder="Name, category, SKU or barcode"
                aria-label="Find a tracked product"
                type="search"
                className={input + " w-full"}
                value={search}
                onChange={(e) => {
                  setPage(0);
                  setSearch(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  const code = search.trim().toUpperCase();
                  const found = filtered.find((row) => row.barcode === code || row.sku === code);
                  if (!code || !found) {
                    toast.error("No exact SKU or barcode in this filter");
                    return;
                  }
                  focusQuantity(found, filtered);
                }}
              />
            )}
            {!!recount.length && (
              <div role="alert" className="rounded-lg bg-muted p-3 text-sm">
                Changed since counting. Recount these products before including them again:{" "}
                {recount.join(", ")}.
                <button className="ml-2 underline" onClick={() => setRecount([])}>
                  Dismiss
                </button>
              </div>
            )}
            {loading ? (
              <p role="status">Loading products…</p>
            ) : !shown.length ? (
              <p className="py-6 text-sm text-muted-foreground">
                {products.length ? (
                  "No items match the current filter."
                ) : (
                  <>
                    Enable tracking in the{" "}
                    <Link className="underline" to="/admin/menu">
                      catalog
                    </Link>{" "}
                    to start counting.
                  </>
                )}
              </p>
            ) : (
              <div className="divide-y divide-border">
                <div className="hidden grid-cols-[1fr_5rem_7rem_5rem_3rem] items-center gap-3 pb-2 text-xs text-muted-foreground sm:grid">
                  <span>Product</span>
                  <span>On hand</span>
                  <span>{kind === "COUNT" ? "Counted" : "Write off"}</span>
                  <span>After</span>
                  <span />
                </div>
                {shown.map((item) => {
                  const entry = byId.get(item.id);
                  const suggested = suggestedUnits(item);
                  return (
                    <div
                      key={item.id}
                      className="grid grid-cols-[1fr_6rem_4rem_2rem] items-center gap-3 py-3 text-sm sm:grid-cols-[1fr_5rem_7rem_5rem_3rem]"
                    >
                      <div className="col-span-full min-w-0 break-words sm:col-span-1">
                        <p className="font-medium">{item.nameEn}</p>
                        <p className="text-xs text-muted-foreground">
                          {[item.sku, item.barcode, item.category.nameEn]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.onOrder} on order
                          {item.initialStock ? " · Target " + item.initialStock : ""}
                        </p>
                        {!drafts.length &&
                          suggested !== null &&
                          suggested > 0 &&
                          productStatus(item) !== "available" && (
                            <Link
                              className="text-xs font-medium text-primary underline"
                              to={"/admin/purchase-orders?product=" + item.id}
                            >
                              Order {suggested} to reach target
                            </Link>
                          )}
                      </div>
                      <span className="tabular-nums">
                        <span className="sm:hidden">Now </span>
                        {item.stock}
                      </span>
                      {reviewing ? (
                        <strong>{entry?.value}</strong>
                      ) : (
                        <input
                          ref={(element) => {
                            if (element) quantityRef.current.set(item.id, element);
                            else quantityRef.current.delete(item.id);
                          }}
                          className={input + " w-full aria-invalid:border-destructive"}
                          title={entry?.issue || undefined}
                          type="text"
                          inputMode="numeric"
                          maxLength={10}
                          placeholder="—"
                          aria-label={movementNames[kind] + " units for " + item.nameEn}
                          aria-invalid={!!entry && !entry.valid}
                          value={entry?.value ?? ""}
                          disabled={busy || (!entry && entries.length >= 100)}
                          onChange={(e) => change(item, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              searchRef.current?.focus();
                              searchRef.current?.select();
                            }
                          }}
                        />
                      )}
                      <div className="tabular-nums">
                        {entry?.valid ? (
                          <>
                            <span>{entry.after}</span>
                            <span
                              className={
                                "block text-xs " +
                                (entry.delta < 0 ? "text-destructive" : "text-primary")
                              }
                            >
                              {signedUnits(entry.delta)}
                            </span>
                          </>
                        ) : (
                          "—"
                        )}
                      </div>
                      <button
                        disabled={busy}
                        className="p-1 text-muted-foreground hover:text-primary"
                        title="View item movements"
                        aria-label={"History for " + item.nameEn}
                        onClick={() => setParams({ history: item.id })}
                      >
                        <History size={18} />
                      </button>
                      {entry && !entry.valid && (
                        <p role="alert" className="col-span-full text-xs text-destructive">
                          {kind === "COUNT"
                            ? "Enter a whole count of zero or more."
                            : "Enter a whole quantity between 1 and the stock on hand."}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {!reviewing && filtered.length > pageSize && (
              <div className="flex items-center justify-end gap-3 text-sm">
                <button className={secondary} disabled={!page} onClick={() => setPage(page - 1)}>
                  Previous
                </button>
                <span>
                  {page + 1} / {Math.ceil(filtered.length / pageSize)}
                </span>
                <button
                  className={secondary}
                  disabled={(page + 1) * pageSize >= filtered.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
            {reviewing && (
              <label className="block text-sm">
                Adjustment reference
                <input
                  className={input + " mt-1 block w-full sm:max-w-md"}
                  maxLength={64}
                  placeholder="e.g. COUNT-001"
                  value={reference}
                  disabled={busy}
                  onChange={(e) => setReference(e.target.value)}
                />
                <span className="mt-1 block text-xs text-muted-foreground">
                  Use one unique reference for this batch. Keep the same reference on retry.
                </span>
              </label>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {drafts.length > 0 && (
              <div className="sticky bottom-1 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-md">
                {invalid && (
                  <button
                    className="w-full text-left text-sm text-destructive underline"
                    disabled={loading}
                    onClick={() => {
                      setSearch("");
                      setFilter("all");
                      focusQuantity(invalid.item, products);
                    }}
                  >
                    Fix {invalid.item.nameEn} · {invalid.issue}
                  </button>
                )}
                <span className="mr-auto text-sm">
                  {drafts.length} / 100 items{" "}
                  {valid
                    ? " · Net change " + signedUnits(entries.reduce((n, e) => n + e.delta, 0))
                    : " · Check quantities"}
                </span>
                {reviewing ? (
                  <>
                    <button disabled={busy} className={secondary} onClick={() => setReview(false)}>
                      Back
                    </button>
                    <button
                      className={primary}
                      disabled={busy || loading || !reference.trim()}
                      onClick={() => void submit()}
                    >
                      {busy ? "Saving…" : "Confirm adjustment"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className={secondary}
                      disabled={busy}
                      onClick={() => {
                        if (!discard) {
                          setDiscard(true);
                          return;
                        }
                        setDrafts([]);
                        setDiscard(false);
                        setReference("");
                        setError("");
                      }}
                    >
                      {discard ? "Confirm discard" : "Clear"}
                    </button>
                    <button
                      className={primary}
                      disabled={!valid || loading}
                      onClick={() => {
                        setReview(true);
                        setDiscard(false);
                        setError("");
                      }}
                    >
                      Review changes
                    </button>
                  </>
                )}
              </div>
            )}
          </section>
          <p className="text-sm text-muted-foreground">
            For deliveries, use{" "}
            <Link className="underline" to="/admin/purchase-orders">
              purchase orders
            </Link>{" "}
            or{" "}
            <Link className="underline" to="/admin/menu?stock=tracked">
              Receive in the catalog
            </Link>
            . Ingredient batches have a separate inventory.
          </p>
        </>
      )}
    </div>
  );
}
