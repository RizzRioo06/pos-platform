import { workflowLabels } from "../lib/workflowLabels";
import { CURRENCY_SYMBOL } from "../../../utils/format";
import { Clock } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import {
  getOrderingSettings,
  updateOrderingSettings,
  type OrderingConfiguration,
  type OrderingDefaults,
  type OrderingSettings,
  type WorkflowName,
  type WorkflowSuggestion,
} from "../../../api/settingsApi";
import { Button } from "../../../shared/ui/Button";
import { getErrorMessage } from "../../../utils/errors";

const field =
  "mt-1 block min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base font-normal";
function toDraft(values: OrderingDefaults) {
  return {
    defaultOrderType: values.defaultOrderType,
    stockedProductDefault: values.stockedProductDefault ?? false,
    tableOrdering: values.tableOrdering ?? true,
    automaticKitchen: values.automaticKitchen ?? true,
    printReceiptByDefault: values.printReceiptByDefault ?? true,
    acceptCash: values.acceptCash ?? true,
    acceptPromptPay: values.acceptPromptPay ?? true,
    defaultDeliveryFee: String(values.defaultDeliveryFee),
    defaultBoxFee: String(values.defaultBoxFee),
    opensAt: values.opensAt,
    closesAt: values.closesAt,
    allDay: values.opensAt === "00:00" && values.closesAt === "00:00",
  };
}

type Draft = ReturnType<typeof toDraft>;
function workflowFields(values: WorkflowSuggestion): WorkflowSuggestion {
  const { defaultOrderType, tableOrdering, automaticKitchen, stockedProductDefault } = values;
  return { defaultOrderType, tableOrdering, automaticKitchen, stockedProductDefault };
}

function displayFields(draft: Draft) {
  const yesNo = (value: boolean) => (value ? "On" : "Off");
  const type = { DINE_IN: "Dine-in", TAKEAWAY: "Counter / takeaway", DELIVERY: "Delivery" };
  return {
    "New staff order": type[draft.defaultOrderType],
    "Table orders": yesNo(draft.tableOrdering),
    "Automatic kitchen tickets": yesNo(draft.automaticKitchen),
    "New catalog items": draft.stockedProductDefault ? "Stocked product" : "Prepared item",
    "Receipt printing": yesNo(draft.printReceiptByDefault),
    Cash: yesNo(draft.acceptCash),
    PromptPay: yesNo(draft.acceptPromptPay),
    "Delivery fee": CURRENCY_SYMBOL + draft.defaultDeliveryFee,
    "New item box fee": CURRENCY_SYMBOL + draft.defaultBoxFee,
    Hours: draft.allDay ? "All day" : draft.opensAt + " – " + draft.closesAt,
  };
}

function changes(saved: OrderingSettings, draft: Draft) {
  const before = displayFields(toDraft(saved));
  const after = displayFields(draft);
  return (Object.keys(before) as (keyof typeof before)[])
    .filter((key) => before[key] !== after[key])
    .map((key) => ({ key, before: before[key], after: after[key] }));
}

export function OrderingDefaultsCard({ onSaved }: { onSaved?: (value: OrderingSettings) => void }) {
  const [config, setConfig] = useState<OrderingConfiguration>();
  const [draft, setDraft] = useState<ReturnType<typeof toDraft>>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [custom, setCustom] = useState<WorkflowSuggestion>();
  function replaceDraft(values: OrderingDefaults) {
    setCustom(undefined);
    setDraft(toDraft(values));
  }
  useEffect(() => {
    let active = true;
    getOrderingSettings()
      .then((next) => {
        if (!active) return;
        setConfig(next);
        replaceDraft(next.settings);
      })
      .catch((cause) => {
        if (active) setError(getErrorMessage(cause, "Unable to load ordering defaults"));
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const preview = config && draft ? changes(config.settings, draft) : [];
  const changed = preview.length > 0;
  const invalidHours = draft && !draft.allDay && draft.opensAt === draft.closesAt;
  async function save(event: FormEvent) {
    event.preventDefault();
    if (
      !config ||
      !draft ||
      !changed ||
      saving ||
      invalidHours ||
      (!draft.acceptCash && !draft.acceptPromptPay)
    )
      return;
    setSaving(true);
    setError("");
    try {
      const settings = await updateOrderingSettings({
        version: config.settings.version,
        ...(config.settings.stockedProductDefault !== undefined
          ? { stockedProductDefault: draft.stockedProductDefault }
          : {}),
        tableOrdering: draft.tableOrdering,
        automaticKitchen: draft.automaticKitchen,
        printReceiptByDefault: draft.printReceiptByDefault,
        acceptCash: draft.acceptCash,
        acceptPromptPay: draft.acceptPromptPay,
        defaultOrderType: draft.defaultOrderType,
        defaultDeliveryFee: Number(draft.defaultDeliveryFee),
        defaultBoxFee: Number(draft.defaultBoxFee),
        opensAt: draft.allDay ? "00:00" : draft.opensAt,
        closesAt: draft.allDay ? "00:00" : draft.closesAt,
      });
      setConfig({
        ...config,
        settings,
        previousSettings:
          settings.version === config.settings.version ? config.previousSettings : config.settings,
      });
      replaceDraft(settings);
      onSaved?.(settings);
      toast.success("Ordering defaults saved");
    } catch (cause) {
      setError(getErrorMessage(cause, "Unable to save ordering defaults"));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section
      className="rounded-xl border border-border bg-card shadow-sm"
      aria-labelledby="ordering-title"
    >
      <div className="flex items-center gap-3 border-b border-border px-6 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
          <Clock aria-hidden="true" className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h3 id="ordering-title" className="font-semibold">
            Ordering defaults
          </h3>
          <p className="text-sm text-muted-foreground">
            Set automatic hours and starting values for new orders and items.
          </p>
        </div>
      </div>
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 px-6 pt-4 text-sm text-destructive"
        >
          {error}
          <Button
            variant="outline"
            onClick={() => {
              setConfig(undefined);
              setError("");
              setAttempt((x) => x + 1);
            }}
          >
            Reload saved values
          </Button>
        </div>
      )}
      {config && draft ? (
        <form onSubmit={save}>
          <fieldset disabled={saving} className="min-w-0 space-y-5 p-6 text-sm">
            {config.suggestions && (
              <div className="space-y-2">
                <p className="font-medium">Choose a starting workflow</p>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(workflowLabels) as WorkflowName[]).map((key) => {
                    const choice = config.suggestions?.[key];
                    if (!choice) return null;
                    const fields = workflowFields(choice);
                    const matches = (Object.keys(fields) as (keyof WorkflowSuggestion)[]).every(
                      (field) => fields[field] === draft[field],
                    );
                    return (
                      <Button
                        key={key}
                        variant={matches ? "primary" : "outline"}
                        aria-pressed={matches}
                        onClick={() => {
                          setCustom(custom ?? workflowFields(draft));
                          setDraft({ ...draft, ...fields });
                        }}
                      >
                        {workflowLabels[key]}
                      </Button>
                    );
                  })}
                  {custom && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setDraft({ ...draft, ...custom });
                        setCustom(undefined);
                      }}
                    >
                      Return to custom choices
                    </Button>
                  )}
                </div>
                <p className="text-muted-foreground">
                  Customize any choice below. Suggestions keep your hours, fees, receipt preference
                  and payment methods. Retail starts new items as stocked products.
                </p>
              </div>
            )}
            <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer font-medium">
                Replace all ordering defaults
              </summary>
              <p className="my-2 text-muted-foreground">
                These full presets also replace hours, fees, receipt preferences and payment methods
                in the draft. Both enable cash and PromptPay.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => replaceDraft(config.presets.tableService)}>
                  Table service
                </Button>
                <Button
                  variant="outline"
                  onClick={() => replaceDraft(config.presets.counterService)}
                >
                  Counter service
                </Button>
              </div>
            </details>
            {config.previousSettings && (
              <Button
                variant="outline"
                disabled={changed}
                onClick={() => replaceDraft(config.previousSettings!)}
              >
                Preview previous settings
              </Button>
            )}
            {config.settings.stockedProductDefault !== undefined && (
              <label className="flex items-start gap-3 rounded-lg border border-border p-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={draft.stockedProductDefault}
                  onChange={(e) => setDraft({ ...draft, stockedProductDefault: e.target.checked })}
                />
                <span>
                  <span className="block font-medium">
                    Start new catalog items as stocked products
                  </span>
                  <span className="text-muted-foreground">
                    New forms start with stock tracking on, preparation and packaging off. Existing
                    items stay unchanged.
                  </span>
                </span>
              </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  [
                    "tableOrdering",
                    "Table orders and table QR",
                    "Turn off for counter-only or delivery service.",
                  ],
                  [
                    "automaticKitchen",
                    "Automatic kitchen tickets",
                    "Route prepared items to the kitchen printer or screen. Product costs and returns stay the same.",
                  ],
                  [
                    "printReceiptByDefault",
                    "Select receipt printing at checkout",
                    "Staff can change this for each payment and print later from paid orders.",
                  ],
                  ["acceptCash", "Cash", "Allow staff to collect cash, including split payments."],
                  [
                    "acceptPromptPay",
                    "PromptPay",
                    "Allow staff to record verified transfers. Online checkout stays separate.",
                  ],
                ] as const
              ).map(([key, label, help]) => (
                <label
                  key={key}
                  className="flex items-start gap-3 rounded-lg border border-border p-3"
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={draft[key]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        [key]: e.target.checked,
                        ...(key === "tableOrdering" &&
                        !e.target.checked &&
                        draft.defaultOrderType === "DINE_IN"
                          ? { defaultOrderType: "TAKEAWAY" as const }
                          : {}),
                      })
                    }
                  />
                  <span>
                    <span className="block font-medium">{label}</span>
                    <span className="text-muted-foreground">{help}</span>
                  </span>
                </label>
              ))}
            </div>
            {!draft.acceptCash && !draft.acceptPromptPay && (
              <p role="alert" className="text-destructive">
                Choose at least one staff payment method.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="font-medium">
                New staff order
                <select
                  className={field}
                  value={draft.defaultOrderType}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      defaultOrderType: e.target.value as OrderingDefaults["defaultOrderType"],
                    })
                  }
                >
                  <option disabled={!draft.tableOrdering} value="DINE_IN">
                    Dine-in
                  </option>
                  <option value="TAKEAWAY">Counter / takeaway</option>
                  <option value="DELIVERY">Delivery</option>
                </select>
              </label>
              {(["defaultDeliveryFee", "defaultBoxFee"] as const).map((key) => (
                <label key={key} className="font-medium">
                  {key === "defaultDeliveryFee" ? "Delivery fee" : "New item box fee"} (
                  {CURRENCY_SYMBOL})
                  <input
                    required
                    className={field}
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft[key]}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <p className="text-muted-foreground">
              Staff can adjust delivery fees. Box fees apply only to items with packaging enabled.
              Existing items and orders keep their prices.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <span className="font-medium">Automatic ordering hours · {config.timeZone}</span>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.allDay}
                  onChange={(e) => setDraft({ ...draft, allDay: e.target.checked })}
                />
                Open all day
              </label>
            </div>
            {!draft.allDay && (
              <div className="grid grid-cols-2 gap-4">
                {(["opensAt", "closesAt"] as const).map((key) => (
                  <label key={key} className="min-w-0 font-medium">
                    {key === "opensAt" ? "Opens" : "Closes"}
                    <input
                      className={field}
                      type="time"
                      required
                      value={draft[key]}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
            )}
            {invalidHours ? (
              <p role="alert" className="text-destructive">
                Choose different times or select Open all day.
              </p>
            ) : (
              <p className="text-muted-foreground">
                {!draft.allDay && draft.opensAt > draft.closesAt && "Closes the following day. "}
                Manual table overrides take priority.
              </p>
            )}
            {changed && (
              <div aria-live="polite" className="rounded-lg bg-muted/50 p-4">
                <h4 className="font-medium">Review changes</h4>
                <dl className="my-2 space-y-1">
                  {preview.map(({ key, before, after }) => (
                    <div key={key} className="flex flex-wrap justify-between gap-x-4">
                      <dt>{key}</dt>
                      <dd>
                        <span className="text-muted-foreground">{before}</span> →{" "}
                        <strong>{after}</strong>
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="text-muted-foreground">
                  Saving keeps one previous version. Existing orders keep their kitchen routing.
                </p>
                {config.settings.tableOrdering && !draft.tableOrdering && (
                  <p>
                    After saving, use View all open bills in Orders to review unpaid table orders.
                  </p>
                )}
                {config.settings.automaticKitchen && !draft.automaticKitchen && (
                  <p>
                    Check Shop setup for pending kitchen prints and screen tickets after saving.
                  </p>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                disabled={!changed}
                onClick={() => replaceDraft(config.settings)}
              >
                Discard
              </Button>
              <Button
                type="submit"
                busy={saving}
                disabled={!changed || invalidHours || (!draft.acceptCash && !draft.acceptPromptPay)}
              >
                Save defaults
              </Button>
            </div>
          </fieldset>
        </form>
      ) : (
        !error && <p className="p-6 text-sm text-muted-foreground">Loading ordering defaults…</p>
      )}
    </section>
  );
}
