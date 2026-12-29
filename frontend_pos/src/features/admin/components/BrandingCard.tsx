import { BrandImage } from "../../../shared/BrandImage";
import { IMAGE_GUIDANCE, IMAGE_ACCEPT } from "../../../shared/imageUpload";
import { useState, type FormEvent } from "react";
import { Palette, Store, ShoppingBag, Utensils } from "lucide-react";
import toast from "react-hot-toast";
import { API_BASE_URL } from "../../../api/client";
import { updateShopSettings } from "../../../api/settingsApi";
import { uploadImage } from "../../../api/uploadApi";
import { PRODUCT_IDENTITY } from "../../../config/product";
import {
  presentationOf,
  presentationStyle,
  storefrontPresets,
  type ShopPresentation,
  type StorefrontPreset,
} from "../../../shared/presentation";
import { shopLogoUrl } from "../../../shared/shopProfile";
import { Button } from "../../../shared/ui/Button";
import { Input, Textarea } from "../../../shared/ui/Fields";
import { getErrorMessage } from "../../../utils/errors";
import { storefrontCopy } from "../../customer/showcaseCopy";
import { useShopBrand } from "../layout/shopBrand";

const icons = { SHOP: Store, FOOD: Utensils, RETAIL: ShoppingBag };
const copyFields = [
  ["heroTitle", "Headline", "title", 80],
  ["heroSubtitle", "Second line", "subtitle", 80],
  ["heroDescription", "Introduction", "intro", 300],
  ["heroButtonLabel", "Catalog button", "viewMenu", 40],
] as const;

export function BrandingCard({ openProfile }: { openProfile: () => void }) {
  const { brand, failed, retry, onSaved } = useShopBrand();
  const [changes, setChanges] = useState<Partial<ShopPresentation>>({});
  const [busy, setBusy] = useState<"upload" | "save" | null>(null);
  const [error, setError] = useState("");
  if (!brand)
    return failed ? (
      <div role="alert" className="flex flex-wrap items-center gap-3 p-6">
        Unable to load branding.{" "}
        <Button variant="outline" onClick={retry}>
          Try again
        </Button>
      </div>
    ) : (
      <p role="status" className="p-6 text-muted-foreground">
        Loading branding…
      </p>
    );

  const original = presentationOf(brand);
  const draft = { ...original, ...changes };
  const normalized = presentationOf(draft);
  const patch = Object.fromEntries(
    Object.entries(normalized).filter(
      ([key, value]) => value !== original[key as keyof ShopPresentation],
    ),
  );
  const dirty = Object.keys(patch).length > 0;
  const preset = storefrontPresets[draft.storefrontPreset];
  const defaults = storefrontCopy({ storefrontPreset: draft.storefrontPreset });
  const text = storefrontCopy(normalized);
  const logo = shopLogoUrl(brand.logoUrl, API_BASE_URL) || PRODUCT_IDENTITY.logoUrl;
  const hero = shopLogoUrl(draft.heroImageUrl, API_BASE_URL) || PRODUCT_IDENTITY.coverUrl;
  const edit = (next: Partial<ShopPresentation>) =>
    setChanges((current) => ({ ...current, ...next }));
  async function upload(file?: File) {
    if (!file || busy) return;
    setError("");
    setBusy("upload");
    try {
      edit({ heroImageUrl: (await uploadImage(file, "cover")).url });
    } catch (cause) {
      setError(getErrorMessage(cause, "Unable to upload the cover image"));
    } finally {
      setBusy(null);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || busy) return;
    setBusy("save");
    setError("");
    try {
      onSaved(await updateShopSettings(patch));
      setChanges({});
      toast.success("Branding published");
    } catch (cause) {
      setError(getErrorMessage(cause, "Unable to publish branding"));
    } finally {
      setBusy(null);
    }
  }
  return (
    <form
      aria-labelledby="brand-heading"
      onSubmit={save}
      className="rounded-xl border border-border bg-card shadow-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
        <div className="flex items-center gap-3">
          <Palette aria-hidden="true" className="h-5 w-5 text-primary" />
          <div>
            <h3 id="brand-heading" className="font-semibold">
              Shop branding
            </h3>
            <p className="text-sm text-muted-foreground">
              Choose the look and wording of your storefront.
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={openProfile}>
          Edit name & logo
        </Button>
      </header>
      <fieldset disabled={!!busy} className="min-w-0 space-y-6 p-5">
        <div>
          <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Storefront style">
            {(Object.keys(storefrontPresets) as StorefrontPreset[]).map((id) => {
              const Icon = icons[id];
              return (
                <button
                  type="button"
                  key={id}
                  aria-pressed={draft.storefrontPreset === id}
                  onClick={() => edit({ storefrontPreset: id })}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-lg border border-border text-sm font-semibold hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {storefrontPresets[id].name}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Styles change labels and navigation. Your orders, inventory and permissions stay the
            same. Custom text and colors take priority.
          </p>
        </div>
        <div className="grid gap-6 xl:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {(["brandColor", "accentColor"] as const).map((key) => {
                const color = draft[key] ?? preset[key];
                return (
                  <label key={key} className="text-sm">
                    {key === "brandColor" ? "Brand color" : "Accent color"}
                    <span className="mt-1 flex items-center gap-2 rounded-lg border border-border p-2">
                      <input
                        type="color"
                        value={color}
                        className="h-8 w-10 cursor-pointer"
                        onChange={(e) => edit({ [key]: e.target.value })}
                      />
                      <span className="font-mono text-xs">{color.toUpperCase()}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              The preview shows the public site. Staff screens adjust your colors for contrast in
              light and dark mode.
            </p>
            {copyFields.map(([key, label, placeholder, maxLength]) => {
              const Field = key === "heroDescription" ? Textarea : Input;
              return (
                <label key={key} className="block text-sm">
                  {label}
                  <Field
                    id={"shop-" + key}
                    className="mt-1"
                    placeholder={defaults[placeholder]}
                    value={draft[key] ?? ""}
                    maxLength={maxLength}
                    onChange={(event) => edit({ [key]: event.target.value })}
                  />
                </label>
              );
            })}
            <div>
              <label className="block text-sm">
                Cover image
                <input
                  type="file"
                  accept={IMAGE_ACCEPT}
                  className="mt-2 block w-full text-sm file:mr-3 file:rounded-lg file:bg-muted file:px-3 file:py-2"
                  onChange={(e) => {
                    void upload(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <p role="status" className="mt-1 text-xs text-muted-foreground">
                {busy === "upload"
                  ? "Uploading…"
                  : IMAGE_GUIDANCE + " Use a square image with the subject centered."}
              </p>
              {draft.heroImageUrl && (
                <Button variant="ghost" size="sm" onClick={() => edit({ heroImageUrl: null })}>
                  Remove image
                </Button>
              )}
            </div>
          </div>
          <div className="min-w-0">
            <p className="mb-2 text-sm font-medium">Homepage preview</p>
            <div
              style={presentationStyle(draft)}
              className="overflow-hidden rounded-xl border border-border bg-white p-5 text-slate-900"
            >
              <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
                <BrandImage className="h-9 w-9 rounded-lg object-contain" alt="" src={logo} />
                <strong className="truncate">{brand.name}</strong>
                <span className="ml-auto text-sm text-primary">{text.menu}</span>
              </div>
              <div className="relative mx-auto my-6 w-3/5 max-w-56">
                <div className="absolute -inset-1 -rotate-12 rounded-[40%] bg-accent" />
                <BrandImage
                  src={hero}
                  fallback={PRODUCT_IDENTITY.coverUrl}
                  className="relative aspect-square w-full rounded-full object-cover"
                  alt="Cover preview"
                />
              </div>
              <div className="[overflow-wrap:anywhere]">
                <p className="text-2xl font-bold leading-tight">
                  {text.title}
                  <span className="block text-primary">{text.subtitle}</span>
                </p>
                <p className="my-3 text-sm text-slate-600">{text.intro}</p>
                <span className="inline-block rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
                  {text.viewMenu}
                </span>
              </div>
            </div>
            <Button
              variant="ghost"
              className="mt-3"
              onClick={() =>
                setChanges(presentationOf({ storefrontPreset: draft.storefrontPreset }))
              }
            >
              Reset to style defaults
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button
            variant="ghost"
            disabled={!Object.keys(changes).length && !error}
            onClick={() => {
              setChanges({});
              setError("");
            }}
          >
            Discard
          </Button>
          <Button type="submit" disabled={!dirty || !!busy} busy={busy === "save"}>
            Publish branding
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
