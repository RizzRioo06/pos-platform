import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import {
  getStaffActivity,
  type StaffActivity,
  type StaffFilters,
} from "../../../api/staffActivityApi";
import { Button } from "../../../shared/ui/Button";
import { Card, CardBody } from "../../../shared/ui/Card";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Input, Select } from "../../../shared/ui/Fields";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

const emptyFilters: StaffFilters = { actorId: "", area: "", start: "", end: "" };

const roleLabel = { ADMIN: "Admin", WAITER: "Waiter" };

function StaffAccess({
  accounts,
  onSelect,
}: {
  accounts: StaffActivity["accounts"];
  onSelect: (id: string) => void;
}) {
  return (
    <details className="rounded-xl border border-border bg-card p-4">
      <summary className="cursor-pointer font-medium">
        Staff accounts and permissions ({accounts.length})
      </summary>
      <div className="mt-4 grid gap-3 text-sm md:grid-cols-2">
        <p className="rounded-lg bg-muted p-3">
          <strong className="mb-1 block">Waiter</strong>
          Can enter and update orders, cancel items, take payments and work with kitchen tickets.
        </p>
        <p className="rounded-lg bg-muted p-3">
          <strong className="mb-1 block">Admin</strong>
          Also manages the catalog, stock, returns, reports, staff accounts and shop settings.
        </p>
      </div>
      <p className="my-3 text-sm text-muted-foreground">
        Select a person to view their recorded activity. Names and roles reflect current accounts.
      </p>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {accounts.map((account) => (
          <li key={account.id} className="min-w-0">
            <button
              type="button"
              onClick={() => onSelect(account.id)}
              className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted"
            >
              <span className="min-w-0 break-words">
                <span className="block font-medium">{account.name}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {account.id.slice(0, 8)}
                </span>
              </span>
              <span className="text-muted-foreground">{roleLabel[account.role]}</span>
            </button>
          </li>
        ))}
      </ul>
      <Link
        to="/admin/settings?section=accounts"
        className="mt-4 inline-block text-sm font-medium text-primary underline"
      >
        Account settings
      </Link>
    </details>
  );
}

function ActivityList({ data }: { data: StaffActivity }) {
  const names = new Map(data.accounts.map((account) => [account.id, account.name]));
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: data.timeZone,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  return (
    <ol aria-label="Recorded events" className="divide-y divide-border">
      {data.events.map((event) => {
        const actor = event.actorId
          ? (names.get(event.actorId) ?? "Former or unknown staff")
          : "Unattributed";
        const action = event.action.replaceAll("_", " ").toLowerCase();
        const target = event.entityType === "User" && names.get(event.entityId);
        return (
          <li
            key={event.id}
            className="grid items-start gap-2 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto]"
          >
            <div className="min-w-0 break-words">
              <p className="font-medium">{actor}</p>
              {event.actorId && (
                <p className="font-mono text-xs text-muted-foreground">
                  {event.actorId.slice(0, 8)}
                </p>
              )}
            </div>
            <div className="min-w-0 break-words">
              <p className="text-sm font-medium">
                {data.areas[event.entityType] ?? event.entityType} · {action}
              </p>
              {event.itemCount != null && (
                <p className="text-sm">
                  {event.itemCount} {event.itemCount === 1 ? "item" : "items"} changed
                </p>
              )}
              {event.adjustment && (
                <p className="text-sm">
                  {event.adjustment.reason} · {formatCurrency(Number(event.adjustment.from))} →{" "}
                  {formatCurrency(Number(event.adjustment.to))}
                </p>
              )}
              {target && <p className="text-sm">{target}</p>}
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                {event.entityId}
              </p>
              {event.entityType === "CashShift" && (
                <Link
                  className="text-sm font-medium text-primary underline"
                  to={"/admin/cash-shifts?shiftId=" + encodeURIComponent(event.entityId)}
                >
                  View shift
                </Link>
              )}
              {event.entityType === "Order" && (
                <Link
                  className="text-sm font-medium text-primary underline"
                  to={"/admin/order-detail?orderId=" + encodeURIComponent(event.entityId)}
                >
                  View order
                </Link>
              )}
              {event.entityType === "MenuItem" && (
                <Link
                  className="text-sm font-medium text-primary underline"
                  to={"/admin/product-stock?history=" + encodeURIComponent(event.entityId)}
                >
                  View stock movements
                </Link>
              )}
            </div>
            <time
              dateTime={event.createdAt}
              className="text-xs tabular-nums text-muted-foreground sm:col-span-2 lg:col-span-1"
            >
              {clock.format(new Date(event.createdAt))}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

export function StaffActivityPage() {
  const [draft, setDraft] = useState(emptyFilters);
  const [query, setQuery] = useState<{ filters: StaffFilters; cursors: string[] }>({
    filters: emptyFilters,
    cursors: [],
  });
  const [data, setData] = useState<StaffActivity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getStaffActivity(query.filters, query.cursors.at(-1), controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setData(null);
          setError(getErrorMessage(cause, "Unable to load staff activity"));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query]);

  const apply = (filters: StaffFilters) => {
    setDraft(filters);
    setQuery({ filters, cursors: [] });
  };
  const invalidRange = !!draft.start && !!draft.end && draft.start > draft.end;
  const pending = (Object.keys(draft) as (keyof StaffFilters)[]).some(
    (key) => draft[key] !== query.filters[key],
  );
  const older = data?.nextCursor;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Staff activity</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Review recorded actions by shop date{data && " · " + data.timeZone}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={loading || pending}
          onClick={() => apply(query.filters)}
        >
          <RefreshCw className="h-4 w-4" /> Refresh
        </Button>
      </header>

      {data && (
        <StaffAccess
          accounts={data.accounts}
          onSelect={(actorId) => apply({ ...emptyFilters, actorId })}
        />
      )}
      <Card>
        <CardBody>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!invalidRange) apply(draft);
            }}
          >
            <div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
              <label className="min-w-0 font-medium">
                Staff member
                <Select
                  className="mt-1"
                  value={draft.actorId}
                  onChange={(e) => setDraft({ ...draft, actorId: e.target.value })}
                >
                  <option value="">All staff and sources</option>
                  <option value="unattributed">Unattributed</option>
                  {draft.actorId &&
                    draft.actorId !== "unattributed" &&
                    !data?.accounts.some((account) => account.id === draft.actorId) && (
                      <option value={draft.actorId}>Staff ID · {draft.actorId.slice(0, 8)}</option>
                    )}
                  {data?.accounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name} · {account.id.slice(0, 8)}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="min-w-0 font-medium">
                Area
                <Select
                  className="mt-1"
                  value={draft.area}
                  onChange={(e) => setDraft({ ...draft, area: e.target.value })}
                >
                  <option value="">All areas</option>
                  {draft.area && !data?.areas[draft.area] && (
                    <option value={draft.area}>{draft.area}</option>
                  )}
                  {Object.entries(data?.areas ?? {}).map(([key, label]) => (
                    <option value={key} key={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="min-w-0 font-medium">
                From
                <Input
                  className="mt-1"
                  type="date"
                  value={draft.start}
                  onChange={(e) => setDraft({ ...draft, start: e.target.value })}
                />
              </label>
              <label className="min-w-0 font-medium">
                Through
                <Input
                  className="mt-1"
                  type="date"
                  value={draft.end}
                  onChange={(e) => setDraft({ ...draft, end: e.target.value })}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={invalidRange || loading}>
                Apply filters
              </Button>
              <Button variant="ghost" onClick={() => apply(emptyFilters)}>
                Clear
              </Button>
              {invalidRange ? (
                <p role="alert" className="text-sm text-destructive">
                  Choose an end date on or after the start date.
                </p>
              ) : (
                pending && (
                  <p role="status" className="text-sm text-muted-foreground">
                    Apply filters to update the list.
                  </p>
                )
              )}
            </div>
          </form>
          <div className="mt-4 border-t border-border">
            {loading ? (
              <p role="status" className="py-5 text-sm text-muted-foreground">
                Loading activity…
              </p>
            ) : error ? (
              <EmptyState
                role="alert"
                title="Activity unavailable"
                description={error}
                action={
                  <Button variant="outline" onClick={() => setQuery({ ...query })}>
                    Retry
                  </Button>
                }
              />
            ) : data?.events.length ? (
              <ActivityList data={data} />
            ) : (
              <EmptyState
                title="No recorded activity"
                description="Try a different date range or staff member."
              />
            )}
          </div>
          {data && !loading && (older || query.cursors.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <Button
                variant="outline"
                disabled={pending || !query.cursors.length}
                onClick={() => setQuery({ ...query, cursors: query.cursors.slice(0, -1) })}
              >
                Newer
              </Button>
              <span className="text-sm text-muted-foreground">Page {query.cursors.length + 1}</span>
              <Button
                variant="outline"
                disabled={pending || !older}
                onClick={() => older && setQuery({ ...query, cursors: [...query.cursors, older] })}
              >
                Older
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
      <p className="text-xs text-muted-foreground">
        Unattributed events have no recorded staff ID. This history covers tracked operations only.
      </p>
    </div>
  );
}
