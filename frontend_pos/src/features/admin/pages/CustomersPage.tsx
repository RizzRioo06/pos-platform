import { LoyaltySettings } from "../components/LoyaltySettings";
import { MemberLoyalty } from "../components/MemberLoyalty";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  getHistory,
  type CustomerHistory,
  type CustomerProfile,
} from "../../../api/customerProfileApi";
import { Button } from "../../../shared/ui/Button";
import { Card, CardBody } from "../../../shared/ui/Card";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { Select } from "../../../shared/ui/Fields";
import { formatCurrency, formatDate, formatTime } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { CustomerDirectory, CustomerEditor, CustomerPages } from "../components/CustomerDirectory";

function PurchaseList({ data }: { data: CustomerHistory }) {
  const { summary, purchases } = data;
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted p-3 text-sm sm:grid-cols-3">
        <div>
          <dt>Paid orders</dt>
          <dd className="font-semibold">{summary.orders}</dd>
        </div>
        <div>
          <dt>Before refunds</dt>
          <dd className="font-semibold">{formatCurrency(Number(summary.gross))}</dd>
        </div>
        <div>
          <dt>Last purchase</dt>
          <dd className="font-semibold">
            {summary.lastPurchase ? formatDate(summary.lastPurchase) : "—"}
          </dd>
        </div>
      </dl>
      <h3 className="font-semibold">Purchase history</h3>
      {!purchases.length && (
        <p className="text-sm text-muted-foreground">
          No paid purchases here. Link a customer at the register or in order details. Cancelled
          orders are excluded.
        </p>
      )}
      {purchases.map((p) => (
        <article key={p.id} className="space-y-2 border-t border-border py-3 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 break-words">
              <Link
                to={"/admin/order-detail?orderId=" + encodeURIComponent(p.id)}
                className="font-medium text-primary underline"
              >
                {p.orderNumber}
              </Link>
              <p className="text-xs text-muted-foreground">
                {formatDate(p.purchasedAt)} · {formatTime(p.purchasedAt)} ·{" "}
                {p.orderType.replaceAll("_", " ").toLowerCase()}
              </p>
            </div>
            <strong>{formatCurrency(Number(p.total))}</strong>
          </div>
          {p.items.map((item, i) => (
            <div key={i} className="break-words">
              <div className="flex justify-between gap-3">
                <span className="min-w-0">
                  {item.quantity} × {item.name}{" "}
                  {item.sku && <span className="text-muted-foreground">· {item.sku}</span>}
                </span>
                <span>{formatCurrency(Number(item.total))}</span>
              </div>
              {item.returns.map((r, j) => (
                <p key={j} className="text-muted-foreground">
                  {r.quantity} {r.replacementSku ? "exchanged for " + r.replacementSku : "returned"}
                </p>
              ))}
            </div>
          ))}
          {Number(p.discount) > 0 && (
            <p>Discount included · {formatCurrency(Number(p.discount))}</p>
          )}
          {Number(p.refund) > 0 && (
            <p className="font-medium">Refunded · {formatCurrency(Number(p.refund))}</p>
          )}
          {p.sharedRefund && (
            <p className="text-muted-foreground">
              A shared bill refund could not be assigned to an individual order.
            </p>
          )}
        </article>
      ))}
    </>
  );
}

function ProfileView({
  id,
  onEdit,
  onClose,
}: {
  id: string;
  onEdit: (c: CustomerProfile) => void;
  onClose: () => void;
}) {
  const [loyalty, setLoyalty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pages, setPages] = useState<string[]>([]);
  const [data, setData] = useState<CustomerHistory>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    getHistory(id, pages.at(-1))
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err, "Could not load customer."));
      });
    return () => {
      active = false;
    };
  }, [id, pages]);
  function reload(next: string[]) {
    setError("");
    setData(undefined);
    setPages([...next]);
  }
  const profile = data?.customer;
  return (
    <DialogFrame
      open
      title="Customer profile"
      busy={saving}
      onClose={onClose}
      className="sm:max-w-2xl"
      footer={
        !loyalty && data && (data.nextCursor || pages.length > 0) ? (
          <CustomerPages pages={pages} next={data.nextCursor} onChange={reload} />
        ) : undefined
      }
    >
      {error ? (
        <p role="alert">
          {error}{" "}
          <Button variant="outline" onClick={() => reload([])}>
            Retry
          </Button>
        </p>
      ) : data && profile ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 break-words">
              <h2 className="text-lg font-semibold">
                {profile.name}
                {!profile.isActive && " (archived)"}
              </h2>
              <p className="text-sm text-muted-foreground">#{profile.id.slice(0, 8)}</p>
              <p className="text-sm">{profile.phone}</p>
              <p className="text-sm">{profile.email}</p>
            </div>
            <Button variant="outline" size="sm" disabled={saving} onClick={() => onEdit(profile)}>
              Edit customer
            </Button>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Customer details">
            <Button
              size="sm"
              aria-pressed={!loyalty}
              disabled={saving}
              variant={loyalty ? "outline" : "primary"}
              onClick={() => setLoyalty(false)}
            >
              Purchases
            </Button>
            <Button
              size="sm"
              aria-pressed={loyalty}
              disabled={saving}
              variant={loyalty ? "primary" : "outline"}
              onClick={() => setLoyalty(true)}
            >
              Loyalty &amp; rewards
            </Button>
          </div>
          {loyalty ? <MemberLoyalty id={id} onBusy={setSaving} /> : <PurchaseList data={data} />}
        </div>
      ) : (
        <p role="status">Loading profile…</p>
      )}
    </DialogFrame>
  );
}

export function CustomersPage() {
  const [settings, setSettings] = useState(false);
  const [archived, setArchived] = useState(false);
  const [view, setView] = useState<string>();
  const [editing, setEditing] = useState<CustomerProfile | "new">();
  const [revision, setRevision] = useState(0);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Customers</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Find a saved profile and review linked purchases.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setSettings(true)}>
            Loyalty settings
          </Button>
          <Button onClick={() => setEditing("new")}>New customer</Button>
        </div>
      </header>
      <Card>
        <CardBody className="space-y-4">
          <div className="max-w-52">
            <Select
              aria-label="Customer status"
              value={archived ? "archived" : "active"}
              onChange={(e) => setArchived(e.target.value === "archived")}
            >
              <option value="active">Active customers</option>
              <option value="archived">Archived customers</option>
            </Select>
          </div>
          <CustomerDirectory key={revision} archived={archived} onSelect={(c) => setView(c.id)} />
        </CardBody>
      </Card>
      {settings && <LoyaltySettings onClose={() => setSettings(false)} />}
      {editing ? (
        <CustomerEditor
          profile={editing === "new" ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={(c) => {
            setArchived(!c.isActive);
            setRevision((r) => r + 1);
            setEditing(undefined);
            setView(c.id);
          }}
        />
      ) : (
        view && <ProfileView id={view} onEdit={setEditing} onClose={() => setView(undefined)} />
      )}
    </div>
  );
}
