import { useLocation, useSearchParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { RefreshCw, Wallet } from "lucide-react";
import toast from "react-hot-toast";
import {
  getDrawer,
  type DrawerAction,
  type DrawerQuery,
  type DrawerView,
} from "../../../api/cashShiftApi";
import { Button } from "../../../shared/ui/Button";
import { Card, CardBody } from "../../../shared/ui/Card";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import { DrawerActionDialog } from "../components/DrawerActionDialog";

const movementNames = {
  CASH: "Cash payment",
  PROMPTPAY: "PromptPay",
  CASH_IN: "Cash in",
  CASH_OUT: "Cash out",
  CASH_REFUND: "Cash refund",
};
const signed = (value: number) => (value > 0 ? "+" : "") + formatCurrency(value);
const variance = (amount: number) => (amount === 0 ? "Balanced" : signed(amount));

export default function CashShiftsPage() {
  // A new history entry always gets a fresh snapshot, even after back/forward navigation.
  const location = useLocation();
  return <CashDrawer key={location.key} />;
}

function CashDrawer() {
  const [params, setParams] = useSearchParams();
  const [query] = useState<DrawerQuery>(() => {
    const result: DrawerQuery = {};
    const id = params.get("shiftId");
    const cursor = params.get("historyCursor");
    const before = params.get("before");
    if (id) result.shiftId = id;
    if (cursor) result.historyCursor = cursor;
    if (before) result.before = Number(before);
    return result;
  });
  const [data, setData] = useState<DrawerView | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<DrawerAction["type"] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getDrawer(query, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(getErrorMessage(cause, "Unable to load the cash drawer."));
      });
    return () => controller.abort();
  }, [query]);

  function load(next: DrawerQuery = {}) {
    const search = new URLSearchParams();
    if (next.shiftId) search.set("shiftId", next.shiftId);
    if (next.before) search.set("before", String(next.before));
    if (next.historyCursor) search.set("historyCursor", next.historyCursor);
    setParams(search, { replace: true });
  }

  if (error)
    return (
      <div role="alert" className="space-y-3">
        <p>{error}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => load(query)}>Refresh drawer</Button>
          {(query.shiftId || query.historyCursor || query.before !== undefined) && (
            <Button variant="outline" onClick={() => load()}>
              Back to current drawer
            </Button>
          )}
        </div>
      </div>
    );
  if (!data) return <p role="status">Loading cash drawer…</p>;
  const { shift, history, movements, nextBefore, nextHistory, timeZone } = data;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const time = (iso: string) => formatter.format(new Date(iso));
  const closed = Boolean(shift?.closedAt);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Cash drawer</h1>
          <p className="mt-1 text-sm text-muted-foreground">One shared drawer · {timeZone}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {closed && (
            <Button variant="outline" onClick={() => load()}>
              Back to current drawer
            </Button>
          )}
          <Button variant="outline" onClick={() => load(query)}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        </div>
      </header>
      {!shift ? (
        <Card>
          <CardBody className="space-y-3">
            <Wallet className="h-7 w-7 text-primary" />
            <h2 className="text-xl font-semibold">No open shift</h2>
            <p className="max-w-xl text-sm text-muted-foreground">
              Count the starting cash before opening. Payments made outside an open shift still
              appear in sales reports but stay outside the drawer history.
            </p>
            <Button onClick={() => setDialog("open")}>Open shift</Button>
          </CardBody>
        </Card>
      ) : (
        <>
          <Card>
            <CardBody className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{closed ? "Closed shift" : "Open shift"}</h2>
                  <p className="text-sm text-muted-foreground">
                    Opened {time(shift.openedAt)} · {shift.openedBy}
                  </p>
                  {shift.closedAt && (
                    <p className="text-sm text-muted-foreground">
                      Closed {time(shift.closedAt)} · {shift.closedBy}
                    </p>
                  )}
                </div>
                {!closed && (
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => setDialog("movement")}>Record movement</Button>
                    <Button variant="outline" onClick={() => setDialog("close")}>
                      Close shift
                    </Button>
                  </div>
                )}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2 rounded-xl bg-primary/10 p-5">
                  <p className="text-sm font-medium">Expected cash</p>
                  <p className="break-all text-3xl font-semibold tabular-nums text-primary">
                    {formatCurrency(shift.expectedCash)}
                  </p>
                  {shift.variance !== null && shift.countedCash !== null && (
                    <div className="space-y-1 border-t border-border pt-3 text-sm">
                      <p>
                        Counted cash <strong>{formatCurrency(shift.countedCash)}</strong>
                      </p>
                      <p>
                        Difference <strong>{variance(shift.variance)}</strong>
                      </p>
                    </div>
                  )}
                  <p className="text-sm text-muted-foreground">
                    PromptPay excluded · {formatCurrency(shift.promptPay)}
                  </p>
                </div>
                <dl className="space-y-2 text-sm">
                  {(
                    [
                      ["Opening float", shift.openingFloat],
                      ["Cash sales after change", shift.cashSales],
                      ["Cash in", shift.cashIn],
                      ["Cash out", -shift.cashOut],
                      ["Cash refunds", -shift.cashRefunds],
                    ] as const
                  ).map(([label, amount]) => (
                    <div
                      key={label}
                      className="flex justify-between gap-3 border-b border-border pb-2"
                    >
                      <dt>{label}</dt>
                      <dd className="font-medium tabular-nums">{signed(amount)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              {!closed && (
                <p className="text-sm text-muted-foreground">
                  Refresh before counting. Payments and split cash refunds are recorded
                  automatically. Enter retail cash refunds, payouts and additional cash only when
                  they physically move.
                </p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <h2 className="mb-3 font-semibold">Shift activity · {shift.revision}</h2>
              {!movements.length && (
                <p className="text-sm text-muted-foreground">No movements on this page.</p>
              )}
              <ol className="divide-y divide-border">
                {movements.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div className="min-w-0 break-words">
                      <p className="font-medium">
                        {movementNames[entry.kind]} · {entry.actor}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {time(entry.createdAt)}
                        {entry.paymentId && " · Payment " + entry.paymentId.slice(0, 8)}
                      </p>
                      {entry.reason && <p className="mt-1">{entry.reason}</p>}
                    </div>
                    <strong className="tabular-nums">
                      {entry.kind === "PROMPTPAY"
                        ? formatCurrency(entry.amount)
                        : signed(
                            ["CASH_OUT", "CASH_REFUND"].includes(entry.kind)
                              ? -entry.amount
                              : entry.amount,
                          )}
                    </strong>
                  </li>
                ))}
              </ol>
              <div className="mt-2 flex flex-wrap gap-2">
                {query.before && (
                  <Button variant="outline" onClick={() => load({ shiftId: shift.id })}>
                    Latest entries
                  </Button>
                )}
                {nextBefore && (
                  <Button
                    variant="outline"
                    onClick={() => load({ ...query, shiftId: shift.id, before: nextBefore })}
                  >
                    Older entries
                  </Button>
                )}
              </div>
            </CardBody>
          </Card>
        </>
      )}
      <Card>
        <CardBody>
          <h2 className="mb-3 font-semibold">Closing history</h2>
          {!history.length && (
            <p className="text-sm text-muted-foreground">No closed shifts yet.</p>
          )}
          <div className="divide-y divide-border">
            {history.map((row) => (
              <button
                key={row.id}
                type="button"
                className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-3 text-left text-sm hover:bg-muted"
                onClick={() => load({ shiftId: row.id })}
              >
                <span>
                  <span className="block font-medium text-primary">
                    {row.closedAt && time(row.closedAt)}
                  </span>
                  {row.closedBy}
                </span>
                <span>
                  Counted {formatCurrency(row.countedCash ?? 0)} · {variance(row.variance ?? 0)}
                </span>
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            {query.historyCursor && (
              <Button variant="outline" onClick={() => load()}>
                Latest shifts
              </Button>
            )}
            {nextHistory && (
              <Button
                variant="outline"
                onClick={() => load({ ...query, historyCursor: nextHistory })}
              >
                Older shifts
              </Button>
            )}
          </div>
        </CardBody>
      </Card>
      {dialog && (
        <DrawerActionDialog
          type={dialog}
          shift={shift}
          onCancel={() => setDialog(null)}
          onRefresh={() => load()}
          onSaved={() => {
            toast.success(
              dialog === "open"
                ? "Shift opened"
                : dialog === "close"
                  ? "Shift closed"
                  : "Movement recorded",
            );
            load(dialog === "close" && shift ? { shiftId: shift.id } : {});
          }}
        />
      )}
    </div>
  );
}
