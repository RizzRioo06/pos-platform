import { useEffect, useState } from "react";
import { listMovements, type Movement, type MovementKind } from "../../../api/productStockApi";
import { movementNames, signedUnits } from "../lib/productStock";
import { getErrorMessage } from "../../../utils/errors";

const button =
  "rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
export function MovementHistory({ itemId, clearItem }: { itemId: string; clearItem: () => void }) {
  const [rows, setRows] = useState<Movement[]>([]);
  const [kind, setKind] = useState<MovementKind | "">("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [pages, setPages] = useState<number[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    listMovements({
      ...(itemId ? { itemId } : {}),
      ...(kind ? { kind } : {}),
      q: query,
      ...(pages.length ? { beforeId: pages[pages.length - 1] } : {}),
    })
      .then((data) => {
        if (active) {
          setRows(data.rows);
          setNext(data.next);
        }
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err, "Could not load movement history."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [itemId, query, pages, kind]);
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="flex min-w-0 flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPages([]);
            setQuery(search.trim());
          }}
        >
          <input
            type="search"
            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm"
            aria-label="Search movement history"
            placeholder="Product, SKU or reference"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className={button}>Search</button>
        </form>
        <select
          className="rounded-lg border border-border bg-background p-2 text-sm"
          aria-label="Movement reason"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as MovementKind | "");
            setPages([]);
          }}
        >
          <option value="">All movements</option>
          {Object.entries(movementNames).map(([key, name]) => (
            <option value={key} key={key}>
              {name}
            </option>
          ))}
        </select>
        {itemId && (
          <button
            className={button}
            onClick={() => {
              setPages([]);
              clearItem();
            }}
          >
            Show all products
          </button>
        )}
        <button className={button} disabled={loading} onClick={() => setPages([])}>
          Refresh
        </button>
      </div>
      {loading ? (
        <p role="status" className="py-6 text-sm">
          Loading changes…
        </p>
      ) : error ? (
        <p role="alert" className="py-6 text-destructive">
          {error}
        </p>
      ) : !rows.length ? (
        <p className="py-6 text-sm text-muted-foreground">
          No matching stock movements. History starts when product tracking was installed.
        </p>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-border">
            {rows.map((row) => (
              <li
                key={row.id}
                className="grid items-center gap-2 py-3 text-sm sm:grid-cols-[1fr_1fr_auto]"
              >
                <div className="min-w-0 break-words">
                  <p className="font-medium">{row.itemName}</p>
                  <p className="font-mono text-xs text-muted-foreground">{row.sku}</p>
                </div>
                <div className="min-w-0 break-words">
                  <p>
                    {movementNames[row.kind]}
                    {row.reference && (
                      <span className="ml-2 text-xs text-muted-foreground">{row.reference}</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {row.actor} · {new Date(row.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex min-w-36 items-center justify-between gap-3 tabular-nums sm:justify-end">
                  <span>
                    {row.before ?? "Untracked"} → {row.after ?? "Untracked"}
                  </span>
                  {row.before !== null && row.after !== null && (
                    <strong
                      className={row.after < row.before ? "text-destructive" : "text-primary"}
                    >
                      {signedUnits(row.after - row.before)}
                    </strong>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {!!(pages.length || next) && (
            <div className="flex justify-end gap-2 pt-3">
              <button
                className={button}
                disabled={!pages.length}
                onClick={() => setPages(pages.slice(0, -1))}
              >
                Newer
              </button>
              <button
                className={button}
                disabled={!next}
                onClick={() => next && setPages([...pages, next])}
              >
                Older
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
