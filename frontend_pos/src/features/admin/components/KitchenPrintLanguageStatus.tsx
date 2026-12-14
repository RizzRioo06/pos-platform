import type { NativeKitchenPrintServiceStatus } from "../../../utils/nativeKitchenPrintService";
import type { KitchenPrintLanguage } from "../../../utils/printerSettings";

export function KitchenPrintLanguageStatus({
  selectedLanguage,
  status,
}: {
  selectedLanguage: KitchenPrintLanguage;
  status: NativeKitchenPrintServiceStatus | null;
}) {
  return (
    <div className="space-y-1 text-xs">
      <p>Frontend selected kitchen language: {selectedLanguage}</p>
      <p>
        Native saved kitchen language: {status?.kitchenLanguage || "Unknown"}
        {status?.kitchenLanguageConfigured === false ? " (default; no saved selection)" : ""}
      </p>
      <p>Frontend printing UI: burmese-kitchen-v2</p>
      <p>
        Native APK: {status?.appVersion || "Unknown"} ({status?.appVersionCode ?? "Unknown"}) ·
        Printing revision: {status?.printingRevision || "Legacy / unknown"}
      </p>
      {status?.kitchenLanguage !== selectedLanguage && (
        <p role="alert" className="text-warning">
          Frontend and native kitchen languages differ or native status is unavailable. Save Printer
          Settings to synchronize before the next ticket.
        </p>
      )}
      <p className="text-muted-foreground">
        Saves apply to the next ticket without restarting the service. MM uses raster printing on
        BLE and SPP; verify SPP raster support on physical paper during setup. If output is missing,
        check the printer before requesting a confirmed reprint.
      </p>
    </div>
  );
}
