import axios from "axios";
import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { api } from "../../../api/client";
import { useAuthStore } from "../../../stores/authStore";
import type { OrderItem } from "../../../types/domain";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage, isUncertainWrite } from "../../../utils/errors";

interface Props {
  item: OrderItem;
  orderId: string;
  onSaved: () => Promise<void>;
}

export function RetailReturnForm({ item, orderId, onSaved }: Props) {
  const admin = useAuthStore((state) => state.user?.role === "ADMIN");
  const [quantity, setQuantity] = useState(1);
  const [exchange, setExchange] = useState(false);
  const [sku, setSku] = useState("");
  const [restock, setRestock] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [confirmedFor, setConfirmedFor] = useState<number | null>(null);
  const returns = item.returns ?? [];
  const returned = returns.reduce((total, row) => total + row.quantity, 0);
  const confirmed = confirmedFor === returned;
  const remaining = item.quantity - returned;
  const paid = Math.round(Number(item.lineTotal) * 100);
  const through = (count: number) => Math.round((paid * count) / item.quantity);
  const refund = (through(returned + quantity) - through(returned)) / 100;
  const valid =
    Number.isInteger(quantity) &&
    quantity > 0 &&
    quantity <= remaining &&
    (!exchange || !!sku.trim());
  const record = async () => {
    if (!valid || saving.current || !confirmed) return;
    saving.current = true;
    setBusy(true);
    setConfirmedFor(null);
    try {
      try {
        await api.post(
          "/api/v1/orders/" + orderId + "/returns",
          {
            itemId: item.id,
            quantity,
            expectedReturned: returned,
            restock,
            replacementSku: exchange ? sku.trim() : null,
          },
          { timeout: 30_000 },
        );
        toast.success(exchange ? "Exchange recorded" : "Refund recorded");
      } catch (error) {
        if (isUncertainWrite(error)) {
          toast.error("Save unconfirmed. Check the sale before returning money or stock again.", {
            duration: 8000,
          });
        } else {
          toast.error(getErrorMessage(error, "Unable to record this return."));
          if (!axios.isAxiosError(error) || error.response?.status !== 409) return;
        }
      }
      await onSaved();
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="my-2 space-y-1 text-xs">
      <p className="break-all font-mono text-muted-foreground">{item.soldSku}</p>
      {returns.map((row) => (
        <p key={row.id}>
          {row.quantity} ×{" "}
          {row.replacementSku
            ? "exchanged for " + row.replacementSku
            : "refunded · " + formatCurrency(Number(row.refund))}{" "}
          · {row.restocked ? "restocked" : "kept out of stock"}
        </p>
      ))}
      {admin && remaining > 0 && (
        <details className="rounded-lg border border-border bg-muted/20 p-3">
          <summary className="cursor-pointer font-medium text-primary">
            Return or exchange · {remaining} eligible
          </summary>
          <fieldset disabled={busy} className="mt-3 grid gap-3 text-sm">
            <div className="flex flex-wrap gap-3">
              <label>
                Action
                <select
                  value={exchange ? "exchange" : "return"}
                  onChange={(event) => {
                    setExchange(event.target.value === "exchange");
                    setConfirmedFor(null);
                  }}
                  className="ml-2 rounded border border-border bg-background p-2"
                >
                  <option value="return">Refund</option>
                  <option value="exchange">Exchange</option>
                </select>
              </label>
              <label>
                Units{" "}
                <input
                  className="w-20 rounded border border-border bg-background p-2"
                  type="number"
                  min={1}
                  max={remaining}
                  value={quantity || ""}
                  onChange={(event) => {
                    setQuantity(Number(event.target.value));
                    setConfirmedFor(null);
                  }}
                />
              </label>
            </div>
            {exchange ? (
              <label>
                Replacement SKU · same product and price
                <input
                  className="mt-1 block w-full rounded border border-border bg-background p-2"
                  value={sku}
                  maxLength={64}
                  onChange={(event) => {
                    setSku(event.target.value);
                    setConfirmedFor(null);
                  }}
                />
              </label>
            ) : (
              <p>
                Refund {formatCurrency(valid ? refund : 0)} through the original payment channel.
                Recording it here sends no money. Delivery fees are excluded. If cash left an open
                drawer, record one cash refund in Cash drawer.
              </p>
            )}
            <label>
              <input
                type="checkbox"
                checked={restock}
                onChange={(event) => {
                  setRestock(event.target.checked);
                  setConfirmedFor(null);
                }}
              />{" "}
              Return sellable units to stock
            </label>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmedFor(event.target.checked ? returned : null)}
              />{" "}
              {exchange
                ? "I checked the replacement SKU and quantity"
                : "I have issued this refund"}
            </label>
            <button
              type="button"
              disabled={busy || !confirmed || !valid}
              onClick={() => void record()}
              className="rounded-lg bg-primary p-2 text-primary-foreground disabled:opacity-50"
            >
              {busy ? "Saving…" : exchange ? "Record exchange" : "Record refund"}
            </button>
          </fieldset>
        </details>
      )}
    </div>
  );
}
