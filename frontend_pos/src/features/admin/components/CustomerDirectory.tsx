import { useEffect, useState } from "react";
import {
  searchCustomers,
  saveCustomer,
  type CustomerProfile,
  type CustomerResults,
} from "../../../api/customerProfileApi";
import { Button } from "../../../shared/ui/Button";
import { Input, Checkbox } from "../../../shared/ui/Fields";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { getErrorMessage } from "../../../utils/errors";

type SelectCustomer = (customer: CustomerProfile) => void;

export function CustomerEditor({
  profile,
  onSaved,
  onClose,
}: {
  profile?: CustomerProfile;
  onSaved: SelectCustomer;
  onClose: () => void;
}) {
  const [name, setName] = useState(profile?.name ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [email, setEmail] = useState(profile?.email ?? "");
  const [active, setActive] = useState(profile?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      onSaved(
        await saveCustomer(
          { name: name.trim(), phone: phone.trim() || null, email: email.trim() || null },
          profile,
          active,
        ),
      );
    } catch (err) {
      setError(getErrorMessage(err, "Could not save customer."));
      setBusy(false);
    }
  }
  return (
    <DialogFrame
      open
      title={profile ? "Edit customer" : "New customer"}
      busy={busy}
      onClose={onClose}
      description="Save details with the customer’s permission. Phone and email are optional. Use fictional details in demos."
    >
      <form
        autoComplete="off"
        className="space-y-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset className="space-y-3" disabled={busy}>
          <label className="block">
            Name
            <Input
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block">
            Phone
            <Input
              type="tel"
              maxLength={40}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
          <label className="block">
            Email
            <Input
              type="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {profile && (
            <label className="flex items-center gap-2">
              <Checkbox checked={!active} onChange={(e) => setActive(!e.target.checked)} />
              Archive profile and keep purchase history
            </label>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} type="submit" disabled={!name.trim()}>
            Save customer
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

export function CustomerPages({
  pages,
  next,
  onChange,
}: {
  pages: string[];
  next: string | null;
  onChange: (pages: string[]) => void;
}) {
  if (!pages.length && !next) return null;
  return (
    <div className="flex items-center justify-between gap-2 pt-3">
      <Button
        variant="outline"
        size="sm"
        disabled={!pages.length}
        onClick={() => onChange(pages.slice(0, -1))}
      >
        Previous
      </Button>
      <span className="text-sm">Page {pages.length + 1}</span>
      <Button
        variant="outline"
        size="sm"
        disabled={!next}
        onClick={() => next && onChange([...pages, next])}
      >
        Next
      </Button>
    </div>
  );
}

function Results({
  query,
  archived,
  onSelect,
  picker,
}: {
  query: string;
  archived: boolean;
  onSelect: SelectCustomer;
  picker: boolean;
}) {
  const [pages, setPages] = useState<string[]>([]);
  const [result, setResult] = useState<CustomerResults>();
  const [error, setError] = useState("");
  function reload(next: string[]) {
    setResult(undefined);
    setError("");
    setPages([...next]);
  }
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () => {
        searchCustomers(query, archived, pages.at(-1))
          .then((data) => {
            if (active) setResult(data);
          })
          .catch((err) => {
            if (active) setError(getErrorMessage(err, "Could not load customers."));
          });
      },
      query ? 220 : 0,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, archived, pages]);
  if (error)
    return (
      <div role="alert">
        {error}{" "}
        <Button variant="outline" onClick={() => reload(pages)}>
          Retry
        </Button>
      </div>
    );
  if (!result)
    return (
      <p role="status" className="py-4 text-muted-foreground">
        Loading customers…
      </p>
    );
  return (
    <>
      {!result.customers.length && (
        <p className="py-6 text-center text-muted-foreground">
          {query
            ? "No matching customers."
            : archived
              ? "No archived customers."
              : "No saved customers yet."}
        </p>
      )}
      <div className="divide-y divide-border">
        {result.customers.map((c) => (
          <button
            type="button"
            key={c.id}
            onClick={() => onSelect(c)}
            className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="min-w-0 break-words">
              <strong className="block">{c.name}</strong>
              <span className="text-muted-foreground">
                {[c.phone, c.email].filter(Boolean).join(" · ") || "No contact details"} · #
                {c.id.slice(0, 8)}
              </span>
            </span>
            <span className="shrink-0 text-primary">{picker ? "Select" : "View"}</span>
          </button>
        ))}
      </div>
      <CustomerPages pages={pages} next={result.nextCursor} onChange={reload} />
    </>
  );
}
export function CustomerDirectory({
  archived = false,
  picker = false,
  onSelect,
}: {
  archived?: boolean;
  picker?: boolean;
  onSelect: SelectCustomer;
}) {
  const [search, setSearch] = useState("");
  const query = search.trim();
  return (
    <div className="space-y-3 text-sm">
      <Input
        type="search"
        aria-label="Search customers"
        placeholder="Search name, phone or email"
        maxLength={254}
        autoComplete="off"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {picker && !query ? (
        <p className="text-muted-foreground">Search for a saved customer or create a profile.</p>
      ) : (
        <Results
          key={String(archived) + ":" + query}
          query={query}
          archived={archived}
          picker={picker}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}

export function CustomerPicker({
  value,
  onChange,
}: {
  value: CustomerProfile | null;
  onChange: (customer: CustomerProfile | null) => void;
}) {
  const [mode, setMode] = useState<"search" | "create" | null>(null);
  function select(c: CustomerProfile) {
    setMode(null);
    onChange(c);
  }
  return (
    <div className="space-y-2 text-sm">
      {value && (
        <p className="break-words">
          Saved customer · <strong>{value.name}</strong> #{value.id.slice(0, 8)}
          {!value.isActive && " (archived)"}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setMode("search")}>
          {value ? "Change customer" : "Link customer (optional)"}
        </Button>
        {value && (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            Unlink
          </Button>
        )}
      </div>
      {mode === "search" && (
        <DialogFrame
          open
          title="Link a customer"
          description="Only this order will be linked. Receipt and delivery details stay separate."
          onClose={() => setMode(null)}
          footer={<Button onClick={() => setMode("create")}>New customer</Button>}
        >
          <CustomerDirectory picker onSelect={select} />
        </DialogFrame>
      )}
      {mode === "create" && <CustomerEditor onClose={() => setMode("search")} onSaved={select} />}
    </div>
  );
}
