import { BrandImage } from "../../../shared/BrandImage";
import { IMAGE_GUIDANCE, IMAGE_ACCEPT } from "../../../shared/imageUpload";
import { Button } from "../../../shared/ui/Button";
import { Input, Textarea, Checkbox } from "../../../shared/ui/Fields";
import { FormField } from "../../../shared/ui/FormField";
import { Card, CardHeader } from "../../../shared/ui/Card";
import { useEffect, useState } from "react";
import { Store } from "lucide-react";
import toast from "react-hot-toast";
import { API_BASE_URL } from "../../../api/client";
import { getAdminShopSettings, updateShopSettings } from "../../../api/settingsApi";
import { uploadImage } from "../../../api/uploadApi";
import { PRODUCT_IDENTITY } from "../../../config/product";
import {
  shopLogoUrl,
  shopProfileChanges,
  shopProfileForm,
  type ShopProfileForm,
  type ShopTextField,
} from "../../../shared/shopProfile";
import { getErrorMessage } from "../../../utils/errors";

export function ShopProfileCard({
  onSaved,
}: {
  onSaved?: (profile: Awaited<ReturnType<typeof updateShopSettings>>) => void;
}) {
  const [form, setForm] = useState<ShopProfileForm | null>(null);
  const [original, setOriginal] = useState<ShopProfileForm | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showWifiPassword, setShowWifiPassword] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    void getAdminShopSettings()
      .then((settings) => {
        if (!active) return;
        const next = shopProfileForm(settings);
        setForm(next);
        setOriginal(next);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const patch = form && original ? shopProfileChanges(form, original) : {};
  const dirty = Object.keys(patch).length > 0;
  const setText = (key: ShopTextField, value: string) =>
    setForm((current) => (current ? { ...current, [key]: value } : current));
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || !dirty || saving || uploading) return;
    if (!form.name.trim()) {
      setSaveError("Shop name is required");
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      const settings = await updateShopSettings(patch);
      const next = shopProfileForm(settings);
      setForm(next);
      setOriginal(next);
      onSaved?.(settings);
      toast.success("Shop profile saved");
    } catch (error) {
      setSaveError(getErrorMessage(error, "Unable to save shop profile"));
    } finally {
      setSaving(false);
    }
  };
  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setSaveError("");
    try {
      setText("logoUrl", (await uploadImage(file, "logo")).url);
    } catch (error) {
      setSaveError(getErrorMessage(error, "Unable to upload shop logo"));
    } finally {
      setUploading(false);
    }
  };
  const input = (key: ShopTextField, label: string, type = "text", maxLength = 300) => (
    <FormField id={`shop-${key}`} label={label}>
      <Input
        id={`shop-${key}`}
        type={type}
        value={form?.[key] ?? ""}
        maxLength={maxLength}
        required={key === "name"}
        onChange={(event) => setText(key, event.target.value)}
      />
    </FormField>
  );
  const configuredLogo = shopLogoUrl(form?.logoUrl, API_BASE_URL);
  const logo = configuredLogo || PRODUCT_IDENTITY.logoUrl;

  return (
    <Card aria-labelledby="shop-profile-title">
      <CardHeader>
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
          <Store className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h3 id="shop-profile-title" className="font-semibold">
            Shop profile
          </h3>
          <p className="text-sm text-muted-foreground">
            Branding, contact details and receipt information
          </p>
        </div>
      </CardHeader>
      {loadError ? (
        <div role="alert" className="space-y-3 p-6">
          <p>Unable to load shop profile.</p>
          <Button
            type="button"
            variant="ghost"
            className="underline"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Try again
          </Button>
        </div>
      ) : !form ? (
        <p role="status" className="p-6 text-muted-foreground">
          Loading shop profile…
        </p>
      ) : (
        <form onSubmit={save} className="ui-card-body space-y-5">
          <fieldset disabled={saving || uploading} className="space-y-4 disabled:opacity-70">
            <div className="flex flex-wrap items-center gap-4">
              <BrandImage
                src={logo}
                alt="Shop logo preview"
                width="72"
                height="72"
                className="h-18 w-18 rounded-lg bg-white object-contain"
              />
              <div className="space-y-1">
                <label htmlFor="shop-logo-file" className="block text-sm">
                  Shop logo
                </label>
                <Input
                  id="shop-logo-file"
                  type="file"
                  accept={IMAGE_ACCEPT}
                  onChange={(event) => {
                    void uploadLogo(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                  className="max-w-full"
                />
                <p className="text-xs text-muted-foreground">{IMAGE_GUIDANCE}</p>
                {form.logoUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="underline"
                    onClick={() => setText("logoUrl", "")}
                  >
                    Remove logo
                  </Button>
                )}
              </div>
            </div>
            {input("name", "Shop name", "text", 120)}
            {input("address", "Address")}
            <div className="grid gap-3 md:grid-cols-2">
              {input("phone", "Phone", "tel", 60)}
              {input("email", "Contact email", "email", 254)}
            </div>
            {input("websiteUrl", "Website", "url", 500)}
            <div className="grid gap-3 md:grid-cols-2">
              {input("mapLink", "Map link", "url", 500)}
              {input("facebookLink", "Facebook link", "url", 500)}
            </div>
            {input("taxId", "Tax ID", "text", 80)}
            {input("lineId", "LINE ID", "text", 101)}
            <div className="space-y-3 border-t border-border pt-4">
              <h4 className="font-medium">Receipt profile</h4>
              <FormField id="shop-receiptHeader" label="Header message">
                <Textarea
                  id="shop-receiptHeader"
                  value={form.receiptHeader}
                  maxLength={300}
                  rows={2}
                  onChange={(event) => setText("receiptHeader", event.target.value)}
                />
              </FormField>
              <FormField id="shop-receiptFooter" label="Footer message">
                <Textarea
                  id="shop-receiptFooter"
                  value={form.receiptFooter}
                  maxLength={500}
                  rows={2}
                  onChange={(event) => setText("receiptFooter", event.target.value)}
                />
              </FormField>
              <div
                aria-label="Receipt profile preview"
                className="mx-auto max-w-xs space-y-1 border-y border-dashed border-slate-400 bg-white p-5 text-center text-sm text-slate-950 shadow-sm"
              >
                <p className="mb-3 border-b border-dashed border-slate-300 pb-2 text-xs text-slate-600">
                  Receipt preview
                </p>
                {configuredLogo && (
                  <BrandImage
                    src={configuredLogo}
                    fallback={null}
                    alt=""
                    className="mx-auto h-12 w-12 object-contain"
                  />
                )}
                <strong>{form.name}</strong>
                {[
                  form.receiptHeader,
                  form.address,
                  form.phone,
                  form.email,
                  form.websiteUrl,
                  form.taxId && `Tax ID: ${form.taxId}`,
                  form.receiptFooter,
                ]
                  .filter(Boolean)
                  .map((line, index) => (
                    <p key={index} className="whitespace-pre-line break-words">
                      {line}
                    </p>
                  ))}
              </div>
            </div>
            <div className="space-y-3 border-t border-border pt-4">
              <h4 className="font-medium">Guest Wi-Fi</h4>
              {input("wifiSsid", "Network name", "text", 120)}
              {input("wifiPassword", "Wi-Fi password", showWifiPassword ? "text" : "password", 120)}
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={showWifiPassword}
                  onChange={(event) => setShowWifiPassword(event.target.checked)}
                />
                Show Wi-Fi password
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-1"
                  checked={form.publishGuestWifi}
                  onChange={(event) => setForm({ ...form, publishGuestWifi: event.target.checked })}
                />
                <span>Share guest Wi-Fi details with customers</span>
              </label>
              <p className="text-xs text-muted-foreground">
                Sharing makes the network name and password visible to customers and on table QR
                prints.
              </p>
            </div>
          </fieldset>
          {uploading && <p role="status">Uploading logo…</p>}
          {saveError && (
            <p role="alert" className="text-sm text-destructive">
              {saveError}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={!dirty || saving || uploading} busy={saving}>
              {saving ? "Saving…" : "Save shop profile"}
            </Button>
            <Button
              type="button"
              disabled={!dirty || saving || uploading}
              onClick={() => {
                setForm(original);
                setSaveError("");
              }}
              variant="outline"
            >
              Discard changes
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
