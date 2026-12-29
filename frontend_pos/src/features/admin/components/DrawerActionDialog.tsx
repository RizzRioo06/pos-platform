import { useRef, useState } from "react";
import axios from "axios";
import {
  saveDrawer,
  type DrawerAction,
  type DrawerView,
  type ManualKind,
} from "../../../api/cashShiftApi";
import { Button } from "../../../shared/ui/Button";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { FormField } from "../../../shared/ui/FormField";
import { Input, Select } from "../../../shared/ui/Fields";
import { validAmount } from "../../../shared/amounts";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

const labels = { open: "Open shift", movement: "Record movement", close: "Close shift" };
const requestKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

interface Props {
  type: DrawerAction["type"];
  shift: DrawerView["shift"];
  onCancel: () => void;
  onRefresh: () => void;
  onSaved: () => void;
}

export function DrawerActionDialog({ type, shift, onCancel, onRefresh, onSaved }: Props) {
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState<ManualKind>("CASH_IN");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<DrawerAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const guard = useRef(false);
  const value = Number(amount);
  const closing = type === "close";
  const manual = type === "movement";
  const expected = shift?.expectedCash ?? 0;
  const valid = validAmount(amount, closing ? 9_999_999_999.99 : undefined);
  const overdraw = manual && kind !== "CASH_IN" && value > expected;
  const canSubmit = valid && !overdraw && (!manual || (value > 0 && !!reason.trim()));
  const difference = (Math.round(value * 100) - Math.round(expected * 100)) / 100;
  const submit = async () => {
    if (!canSubmit || guard.current || stale) return;
    guard.current = true;
    setBusy(true);
    setError("");
    let action = pending;
    try {
      if (!action) {
        if (type === "open") action = { type, openingFloat: value, requestId: requestKey() };
        else if (shift && !shift.closedAt) {
          const { id, revision } = shift;
          action = closing
            ? { type: "close", id, revision, countedCash: value }
            : {
                type: "movement",
                id,
                revision,
                amount: value,
                reason: reason.trim(),
                kind,
                requestId: requestKey(),
              };
        } else throw new Error("No active shift");
        setPending(action);
      }
      await saveDrawer(action);
      onSaved();
    } catch (cause) {
      const status = axios.isAxiosError(cause) ? cause.response?.status : undefined;
      if (!action) {
        setError("Unable to prepare a safe drawer request. Refresh the drawer and try again.");
      } else if (status && status >= 400 && status < 500 && status !== 408) {
        setPending(null);
        // A rejected retry says nothing about the first request's outcome.
        setStale(!!pending || status === 409);
        const message = getErrorMessage(cause, "Unable to record the drawer change.");
        setError(
          pending
            ? message +
                " The original save is still unconfirmed. Refresh and check shift activity before recording another change."
            : message,
        );
      } else {
        setError(
          "The result is uncertain. Retry this exact request or refresh to check the drawer before recording another change.",
        );
      }
    } finally {
      guard.current = false;
      setBusy(false);
    }
  };
  const cancel = pending || stale ? onRefresh : onCancel;
  return (
    <DialogFrame
      open
      title={labels[type]}
      onClose={cancel}
      busy={busy}
      footer={
        <>
          <Button variant="outline" onClick={cancel} disabled={busy}>
            {pending || stale ? "Refresh drawer" : "Cancel"}
          </Button>
          {!stale && (
            <Button onClick={() => void submit()} disabled={!canSubmit || busy} busy={busy}>
              {pending && !busy ? "Retry same request" : closing ? "Confirm close" : labels[type]}
            </Button>
          )}
        </>
      }
    >
      <fieldset disabled={busy || stale || !!pending} className="min-w-0 space-y-4">
        {manual && (
          <FormField id="movement-kind" label="Movement">
            <Select value={kind} onChange={(event) => setKind(event.target.value as ManualKind)}>
              <option value="CASH_IN">Cash in</option>
              <option value="CASH_OUT">Cash out</option>
              <option value="CASH_REFUND">Cash refund</option>
            </Select>
          </FormField>
        )}
        <FormField
          id="drawer-amount"
          label={closing ? "Counted cash" : manual ? "Amount" : "Opening float"}
          error={
            overdraw
              ? "Exceeds expected drawer cash."
              : amount && (!valid || (manual && value === 0))
                ? "Enter a valid amount with up to two decimal places."
                : undefined
          }
        >
          <Input
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </FormField>
        {manual && (
          <FormField
            id="drawer-reason"
            label="Reason or reference"
            description="Use a receipt or expense reference. Leave out personal details."
          >
            <Input maxLength={160} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
        )}
        {closing && (
          <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
            <p>
              Expected cash <strong>{formatCurrency(expected)}</strong>
            </p>
            {valid && (
              <p role="status">
                {difference === 0
                  ? "Balanced"
                  : (difference > 0 ? "Over by " : "Short by ") +
                    formatCurrency(Math.abs(difference))}
              </p>
            )}
            <p>
              Closing saves the count permanently. Refresh and recount if another payment arrives.
            </p>
          </div>
        )}
        {manual && (
          <p className="text-sm text-muted-foreground">
            Record only money physically moved. This entry does not issue a refund or change sales
            or expenses.
            {kind === "CASH_REFUND" &&
              " Split cash refunds are already recorded. Enter a retail cash refund only once."}
          </p>
        )}
      </fieldset>
      {error && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </DialogFrame>
  );
}
