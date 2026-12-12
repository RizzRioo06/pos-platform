import { deployment } from "../config/runtime";
import { Capacitor, registerPlugin } from "@capacitor/core";

interface NativeDocumentPrinterPlugin {
  printHtml(options: {
    html: string;
    jobName: string;
    baseUrl: string;
  }): Promise<{ opened: boolean }>;
}

const NativeDocumentPrinter = registerPlugin<NativeDocumentPrinterPlugin>("NativeDocumentPrinter");

export const isNativeDocumentPrinterAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

export const printNativeHtmlDocument = (html: string, jobName: string) =>
  NativeDocumentPrinter.printHtml({ html, jobName, baseUrl: deployment.apiUrl });
