import { Globe } from "lucide-react";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { getShowcaseSettings, updateShowcaseSettings } from "../../../api/settingsApi";
import { getErrorMessage } from "../../../utils/errors";

export function ShowcaseSettingsCard() {
  const [showPrices, setShowPrices] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void getShowcaseSettings()
      .then((settings) => {
        if (!active) return;
        setShowPrices(settings.showPublicPrices);
        setError(false);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const toggle = async () => {
    if (showPrices === null || saving) return;
    setSaving(true);
    try {
      const settings = await updateShowcaseSettings({ showPublicPrices: !showPrices });
      setShowPrices(settings.showPublicPrices);
      toast.success(
        settings.showPublicPrices ? "Public price tags are on" : "Public price tags are off",
      );
    } catch (cause) {
      toast.error(getErrorMessage(cause, "Unable to save public price tags"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="rounded-xl border border-border bg-card shadow-sm"
      aria-labelledby="showcase-settings-title"
    >
      <div className="flex items-center gap-3 border-b border-border px-6 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
          <Globe className="h-5 w-5 text-primary" aria-hidden="true" />
        </div>
        <div>
          <h3 id="showcase-settings-title" className="font-semibold">
            Public website
          </h3>
          <p className="text-sm text-muted-foreground">Showcase and view-only menu</p>
        </div>
      </div>
      <div className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-6">
          <div>
            <p id="public-price-label" className="font-medium">
              Price tags
            </p>
            <p id="public-price-help" className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Show prices on this shop’s public menu and featured dishes. Chiang Rai favourites use
              the Chiang Rai shop’s setting.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showPrices === true}
            aria-labelledby="public-price-label"
            aria-describedby="public-price-help"
            aria-busy={saving}
            disabled={showPrices === null || saving}
            onClick={() => void toggle()}
            className={`inline-flex min-h-11 min-w-24 shrink-0 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60 ${showPrices ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}
          >
            {saving ? "Saving…" : showPrices === null ? "Loading…" : showPrices ? "On" : "Off"}
          </button>
        </div>
        <p className="text-sm text-muted-foreground">
          Saves immediately. POS and QR ordering prices are unchanged.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Unable to load website settings.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => {
                setError(false);
                setAttempt((value) => value + 1);
              }}
            >
              Try again
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
