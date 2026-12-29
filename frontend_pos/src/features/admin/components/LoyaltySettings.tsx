import { useEffect, useState } from "react";
import {
  readProgram,
  saveProgram,
  type LoyaltyProgram,
  type PointRule,
} from "../../../api/loyaltyApi";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { Button } from "../../../shared/ui/Button";
import { Checkbox, Input } from "../../../shared/ui/Fields";
import { CURRENCY_CODE } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

function RuleList({
  type,
  rows,
  onChange,
}: {
  type: "Tier" | "Reward";
  rows: PointRule[];
  onChange: (rows: PointRule[]) => void;
}) {
  const tiers = type === "Tier";
  const limit = tiers ? 10 : 30;
  function update(index: number, patch: Partial<PointRule>) {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }
  return (
    <section className="space-y-3 border-t border-border pt-4">
      <h3 className="font-semibold">{tiers ? "Membership tiers" : "Rewards"}</h3>
      <p className="text-muted-foreground">
        {tiers
          ? "Start at zero. Higher tiers use total points earned after returns. Redeeming a reward keeps the tier."
          : "Enter benefits your team can hand over, such as a shoe cleaning or a drink. Redemption records the benefit without changing an order or stock."}
      </p>
      {rows.map((row, i) => {
        const base = tiers && i === 0;
        return (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <label className="min-w-28 flex-1">
              {type} name
              <Input
                aria-label={type + " " + (i + 1) + " name"}
                value={row.name}
                maxLength={80}
                required
                pattern=".*\S.*"
                onChange={(e) => update(i, { name: e.target.value })}
              />
            </label>
            <label className="w-28">
              {tiers ? "Earned points" : "Point cost"}
              <Input
                type="number"
                aria-label={type + " " + (i + 1) + " points"}
                inputMode="numeric"
                min={base ? 0 : 1}
                max={99999999}
                step={1}
                readOnly={base}
                value={Number.isFinite(row.points) ? row.points : ""}
                required
                onChange={(e) => update(i, { points: e.target.valueAsNumber })}
              />
            </label>
            {!base && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={"Remove " + type.toLowerCase() + " " + (i + 1)}
                onClick={() => onChange(rows.filter((_, index) => index !== i))}
              >
                Remove
              </Button>
            )}
          </div>
        );
      })}
      {rows.length < limit && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => onChange([...rows, { name: "", points: NaN }])}
        >
          Add {type.toLowerCase()}
        </Button>
      )}
    </section>
  );
}

export function LoyaltySettings({ onClose }: { onClose: () => void }) {
  const [rules, setRules] = useState<LoyaltyProgram>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    readProgram()
      .then((value) => {
        if (active) setRules(value);
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  async function save() {
    if (!rules || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveProgram(rules);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  }
  return (
    <DialogFrame
      open
      title="Loyalty settings"
      busy={busy}
      onClose={onClose}
      className="sm:max-w-2xl"
      description="These rules apply to this shop. Changes to the earning rate apply to future settlements."
      footer={
        <div className="w-full space-y-2">
          {error && (
            <div role="alert" className="text-sm">
              {error}{" "}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setRules(undefined);
                  setError("");
                  setAttempt((v) => v + 1);
                }}
              >
                Reload rules
              </Button>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" form="loyalty-settings" busy={busy} disabled={!rules}>
              Save rules
            </Button>
          </div>
        </div>
      }
    >
      {rules ? (
        <form
          id="loyalty-settings"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy} className="min-w-0 space-y-5 text-sm">
            <div className="space-y-2 rounded-xl bg-muted p-3">
              <label className="flex items-center gap-2 font-semibold">
                <Checkbox
                  checked={rules.enabled}
                  onChange={(e) => setRules({ ...rules, enabled: e.target.checked })}
                />
                Enable loyalty
              </label>
              <p>
                Turning this off pauses enrollment, earning and redemption. Balances and history
                stay available.
              </p>
            </div>
            <label className="block">
              Spend per point ({CURRENCY_CODE})
              <Input
                type="number"
                inputMode="decimal"
                required
                step="0.01"
                min={1}
                max={99999999.99}
                value={Number.isFinite(rules.spendPerPoint) ? rules.spendPerPoint : ""}
                onChange={(e) => setRules({ ...rules, spendPerPoint: e.target.valueAsNumber })}
              />
              <span className="mt-1 block text-muted-foreground">
                Each linked order earns whole points on the paid total after discounts, including
                delivery. Refunds reduce qualifying spend.
              </span>
            </label>
            <RuleList
              type="Tier"
              rows={rules.tiers}
              onChange={(tiers) => setRules({ ...rules, tiers })}
            />
            <RuleList
              type="Reward"
              rows={rules.rewards}
              onChange={(rewards) => setRules({ ...rules, rewards })}
            />
          </fieldset>
        </form>
      ) : (
        !error && <p role="status">Loading rules…</p>
      )}
    </DialogFrame>
  );
}
