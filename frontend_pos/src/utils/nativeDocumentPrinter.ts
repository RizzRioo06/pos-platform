import { deployment } from "../config/runtime";
import { Capacitor, registerPlugin } from "@capacitor/core";

export type LabelMedia = "labelsA4" | "label50" | "label70";

interface NativeDocumentPrinterPlugin {
  printHtml(options: {
    html: string;
    jobName: string;
    baseUrl: string;
    media?: LabelMedia;
  }): Promise<{ opened: boolean }>;
}

const NativeDocumentPrinter = registerPlugin<NativeDocumentPrinterPlugin>("NativeDocumentPrinter");

export const isNativeDocumentPrinterAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

export const printNativeHtmlDocument = (html: string, jobName: string, media?: LabelMedia) =>
  NativeDocumentPrinter.printHtml({
    html,
    jobName,
    baseUrl: deployment.apiUrl,
    ...(media ? { media } : {}),
  });
