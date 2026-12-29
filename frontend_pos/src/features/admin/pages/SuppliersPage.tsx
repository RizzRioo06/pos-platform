import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  listSuppliers,
  saveSupplier,
  listProductReceipts,
  type Supplier,
  type ProductReceipt,
} from "../../../api/supplierApi";
import { getErrorMessage } from "../../../utils/errors";
import { formatCurrency } from "../../../utils/format";

const input = "w-full rounded-lg border border-border bg-background p-2 text-sm";
const button =
  "rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
const primary =
  "rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50";

function ReceiptHistory({
  suppliers,
  initialSupplier = "",
}: {
  suppliers: Supplier[];
  initialSupplier?: string;
}) {
  const [filter, setFilter] = useState(initialSupplier);
  const [pages, setPages] = useState<string[]>([]);
  const [rows, setRows] = useState<ProductReceipt[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setRows([]);
    setNext(null);
    listProductReceipts(filter, pages[pages.length - 1])
      .then((result) => {
        if (active) {
          setRows(result.receipts);
          setNext(result.nextCursor);
        }
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err, "Could not load receipts"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter, pages]);
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Product deliveries</h2>
        <div className="max-w-full">
          <select
            className={input}
            aria-label="Filter deliveries by supplier"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPages([]);
            }}
          >
            <option value="">All deliveries</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.isActive ? "" : " (archived)"}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Receive goods in{" "}
        <Link className="text-primary underline" to="/admin/menu?stock=tracked">
          product stock
        </Link>
        . Delivery costs are recorded separately from expenses.
      </p>
      {loading ? (
        <p role="status">Loading deliveries…</p>
      ) : error ? (
        <p role="alert">
          {error}{" "}
          <button className={button} onClick={() => setPages([...pages])}>
            Retry
          </button>
        </p>
      ) : !rows.length ? (
        <p className="py-4 text-sm text-muted-foreground">
          No recorded deliveries for this selection.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                {["Received", "Supplier", "Product", "Units", "Unit cost", "Total"].map((label) => (
                  <th key={label} className="whitespace-nowrap p-2">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-border last:border-0">
                  <td className="p-2">
                    <span className="font-medium">{row.reference}</span>
                    <div className="whitespace-nowrap text-xs text-muted-foreground">
                      {new Date(row.createdAt).toLocaleString()}
                    </div>
                  </td>
                  <td className="p-2">{row.supplierName ?? "—"}</td>
                  <td className="p-2">
                    {row.itemName}
                    <div className="font-mono text-xs">{row.sku}</div>
                  </td>
                  <td className="p-2">{row.quantity}</td>
                  <td className="p-2 tabular-nums">
                    {row.unitCost === null ? "—" : formatCurrency(Number(row.unitCost))}
                  </td>
                  <td className="p-2 font-medium tabular-nums">
                    {row.totalCost === null ? "—" : formatCurrency(Number(row.totalCost))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(next || pages.length > 0) && (
        <div className="flex justify-end gap-2">
          <button
            className={button}
            disabled={loading || !pages.length}
            onClick={() => setPages(pages.slice(0, -1))}
          >
            Newer
          </button>
          <button
            className={button}
            disabled={loading || !next}
            onClick={() => next && setPages([...pages, next])}
          >
            Older
          </button>
        </div>
      )}
    </section>
  );
}

function SupplierForm({
  supplier,
  onSaved,
  onCancel,
}: {
  supplier?: Supplier;
  onSaved: (supplier: Supplier) => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="rounded-xl border border-border bg-card p-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const fields = new FormData(event.currentTarget);
        const value = (key: string) => String(fields.get(key) ?? "").trim();
        setBusy(true);
        try {
          onSaved(
            await saveSupplier(
              { name: value("name"), phone: value("phone") || null, email: value("email") || null },
              supplier,
              fields.has("active"),
            ),
          );
        } catch (err) {
          setError(getErrorMessage(err, "Could not save supplier"));
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy} className="space-y-4">
        <legend className="font-semibold">{supplier ? "Edit supplier" : "New supplier"}</legend>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <label>
            Supplier name
            <input
              name="name"
              required
              maxLength={120}
              defaultValue={supplier?.name}
              className={input}
            />
          </label>
          <label>
            Phone
            <input
              name="phone"
              type="tel"
              maxLength={40}
              defaultValue={supplier?.phone ?? ""}
              className={input}
            />
          </label>
          <label>
            Email
            <input
              name="email"
              type="email"
              maxLength={254}
              defaultValue={supplier?.email ?? ""}
              className={input}
            />
          </label>
        </div>
        {supplier && (
          <label className="block text-sm">
            <input name="active" type="checkbox" defaultChecked={supplier.isActive} /> Active for
            new deliveries · clear to archive
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button className={primary}>{busy ? "Saving…" : "Save supplier"}</button>
          <button type="button" onClick={onCancel} className={button}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export default function SuppliersPage() {
  const [params] = useSearchParams();
  const requestedSupplier = params.get("deliveries");
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    listSuppliers()
      .then((rows) => {
        if (active) setSuppliers(rows);
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err, "Could not load suppliers"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const deliverySupplier = suppliers.find((s) => s.id === requestedSupplier);
  const visible = suppliers.filter(
    (s) =>
      s.isActive !== archived &&
      [s.name, s.phone, s.email].some((field) =>
        field?.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  return (
    <main className="mx-auto max-w-6xl space-y-5 px-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Suppliers</h1>
        <button
          className={primary}
          disabled={!!editing || loading || !!error}
          onClick={() => setEditing("new")}
        >
          Add supplier
        </button>
      </div>
      {deliverySupplier && (
        <ReceiptHistory
          key={deliverySupplier.id}
          suppliers={suppliers}
          initialSupplier={deliverySupplier.id}
        />
      )}
      {editing && (
        <SupplierForm
          supplier={editing === "new" ? undefined : editing}
          onCancel={() => setEditing(null)}
          onSaved={(saved) => {
            setSuppliers((current) =>
              [saved, ...current.filter((s) => s.id !== saved.id)].sort((a, b) =>
                a.name.localeCompare(b.name),
              ),
            );
            setArchived(!saved.isActive);
            setSearch("");
            setEditing(null);
            toast.success("Supplier saved");
          }}
        />
      )}
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <input
            type="search"
            aria-label="Search suppliers"
            placeholder="Name, phone or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={input + " max-w-sm"}
          />
          <label className="text-sm">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />{" "}
            Show archived only
          </label>
        </div>
        {loading ? (
          <p role="status">Loading suppliers…</p>
        ) : error ? (
          <p role="alert">
            {error}{" "}
            <button className={button} onClick={() => setAttempt(attempt + 1)}>
              Retry
            </button>
          </p>
        ) : !visible.length ? (
          <p className="py-4 text-sm text-muted-foreground">
            {!suppliers.length
              ? "Add your first supplier to link deliveries to a business."
              : "No matching suppliers."}
          </p>
        ) : (
          <ul className="max-h-80 divide-y divide-border overflow-auto">
            {visible.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0 break-words">
                  <p className="font-medium">{s.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {[s.phone, s.email].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <button className={button} disabled={!!editing} onClick={() => setEditing(s)}>
                  Edit
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {!deliverySupplier && (!requestedSupplier || !loading) && (
        <ReceiptHistory suppliers={suppliers} />
      )}
    </main>
  );
}
