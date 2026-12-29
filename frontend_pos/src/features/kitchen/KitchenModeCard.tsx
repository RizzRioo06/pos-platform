import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { changeKitchenMode, getKitchenSettings, type KitchenSettings } from "../../api/kitchenApi";
import { Button } from "../../shared/ui/Button";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { getErrorMessage } from "../../utils/errors";

export function KitchenModeCard({ automaticKitchen = true }: { automaticKitchen?: boolean }) {
  const [settings, setSettings] = useState<KitchenSettings | null>(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const next = await getKitchenSettings();
      setSettings(next);
      setError("");
      return next;
    } catch (error) {
      setError(getErrorMessage(error, "Kitchen settings are unavailable"));
      return null;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const review = async () => {
    if (!settings || busy) return;
    setBusy(true);
    const latest = await load();
    setBusy(false);
    if (!latest) return;
    if (latest.mode !== settings.mode || latest.version !== settings.version) {
      toast.error("Kitchen settings changed. Review the current mode before switching.");
      return;
    }
    setConfirm(true);
  };
  const save = async () => {
    if (!settings || busy) return;
    setBusy(true);
    try {
      setSettings(
        await changeKitchenMode({
          mode: settings.mode === "PRINT" ? "SCREEN" : "PRINT",
          version: settings.version,
          transferPending: true,
        }),
      );
      setConfirm(false);
      toast.success("Kitchen workflow saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to change kitchen workflow"));
      setConfirm(false);
      await load();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="rounded-xl border border-border bg-card p-6 space-y-4"
      aria-label="Kitchen workflow"
    >
      <div>
        <h3 className="text-lg font-semibold">Kitchen workflow</h3>
        <p className="text-sm text-muted-foreground">
          {automaticKitchen
            ? "Choose how the kitchen receives new items."
            : "Automatic tickets are off for new orders. Changing the destination leaves them off."}{" "}
          Payment receipts are unaffected.
        </p>
      </div>
      {error ? (
        <div role="alert">
          {error}{" "}
          <Button variant="outline" disabled={busy} onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : !settings ? (
        <p>Loading kitchen settings…</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div
              className={`rounded-xl border p-4 ${settings.mode === "PRINT" ? "border-primary bg-primary/5" : "border-border"}`}
            >
              <strong>Printed tickets {settings.mode === "PRINT" && "· Selected"}</strong>
              <p className="mt-1 text-sm text-muted-foreground">
                Existing kitchen printer queue and Android printing.
              </p>
            </div>
            <div
              className={`rounded-xl border p-4 ${settings.mode === "SCREEN" ? "border-primary bg-primary/5" : "border-border"}`}
            >
              <strong>Interactive screen {settings.mode === "SCREEN" && "· Selected"}</strong>
              <p className="mt-1 text-sm text-muted-foreground">
                New → Preparing → Ready → Handed over. No automatic kitchen printing.
              </p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {settings.activeTickets} active screen tickets · {settings.pendingPrints} pending paper
            tickets · {settings.inFlightPrints} accepted by a printer
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void review()} disabled={busy}>
              Switch to {settings.mode === "PRINT" ? "kitchen screen" : "printed tickets"}
            </Button>
            <Link className="text-primary underline" to="/admin/kitchen">
              Open kitchen screen
            </Link>
          </div>
          <ConfirmDialog
            open={confirm}
            title={`Switch to ${settings.mode === "PRINT" ? "kitchen screen" : "printed tickets"}?`}
            description={
              settings.mode === "PRINT"
                ? `Transfer ${settings.pendingPrints} unattempted paper tickets to the screen and stop automatic kitchen printing. Tickets already accepted or attempted by a printer must be resolved first. Open the kitchen screen before switching.`
                : "All active kitchen tickets must be handed over, and cancellations acknowledged. Existing history remains available. Future items will use the printer queue."
            }
            confirmText="Switch workflow"
            isBusy={busy}
            onCancel={() => setConfirm(false)}
            onConfirm={() => void save()}
          />
        </>
      )}
    </section>
  );
}
