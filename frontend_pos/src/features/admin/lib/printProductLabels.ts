import {
  isNativeDocumentPrinterAvailable,
  printNativeHtmlDocument,
  type LabelMedia,
} from "../../../utils/nativeDocumentPrinter";

export async function printProductLabels(html: string, media: LabelMedia) {
  if (isNativeDocumentPrinterAvailable()) {
    const result = await printNativeHtmlDocument(html, "Product labels", media);
    if (!result.opened) throw Error("Unable to open the Android print dialog.");
    return;
  }
  // A separate document keeps the checkout and receipt print styles out of the job.
  await new Promise<void>((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.title = "Product labels for printing";
    frame.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0";
    const fail = () => {
      frame.remove();
      reject(Error("Unable to open printing. Check the browser print settings."));
    };
    const timer = window.setTimeout(fail, 15000);
    frame.onload = () => {
      window.clearTimeout(timer);
      const target = frame.contentWindow;
      if (!target) return fail();
      try {
        // Safari and mobile browsers can return from print() before closing the dialog.
        const remove = () => frame.remove();
        target.addEventListener("afterprint", remove, { once: true });
        target.print();
        window.setTimeout(remove, 120000);
        resolve();
      } catch {
        fail();
      }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}
