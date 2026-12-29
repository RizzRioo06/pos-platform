import { saveBlobAsFile } from "../../../utils/fileDownload";
import { deployment } from "../../../config/runtime";
import { stampDemoReport, type DemoReportDocument } from "../../../demo/report";

export type PdfDocLike = DemoReportDocument & {
  internal: { pageSize: { height: number } };
  addPage: () => void;
  setFontSize: (size: number) => void;
  setFont: (family: string, style: string) => void;
  text: (text: string, x: number, y: number) => void;
  output: (type: "blob") => Blob;
};

export const loadPdfTools = async () => {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  return { jsPDF, autoTable };
};

const loadRasterTools = async () => {
  const [{ default: html2canvas }] = await Promise.all([import("html2canvas")]);
  return { html2canvas };
};

export const downloadReportPdf = async (doc: PdfDocLike, filename: string) => {
  stampDemoReport(doc, deployment.demoMode);
  const blob = doc.output("blob");
  return saveBlobAsFile(blob, deployment.demoMode ? `DEMO_${filename}` : filename);
};

export const renderHtmlReportToPdf = async (
  doc: PdfDocLike & {
    addImage: (
      imageData: string,
      format: string,
      x: number,
      y: number,
      width: number,
      height: number,
      alias?: string,
      compression?: "FAST",
    ) => void;
    internal: {
      pageSize: {
        getWidth?: () => number;
        getHeight?: () => number;
        width?: number;
        height?: number;
      };
    };
  },
  html: string,
) => {
  const { html2canvas } = await loadRasterTools();
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-10000px";
  host.style.top = "0";
  host.style.width = "900px";
  host.style.background = "#ffffff";
  host.style.color = "#111827";
  host.style.fontFamily =
    '"CodexNotoSansMyanmar", "Noto Sans Myanmar", "Myanmar Text", "Myanmar MN", "Myanmar Sangam MN", sans-serif';
  host.innerHTML = `
    <style>
      @font-face {
        font-family: "CodexNotoSansMyanmar";
        src: url("/fonts/NotoSansMyanmar-Regular.ttf") format("truetype");
        font-weight: 400;
        font-style: normal;
      }
      .pdf-report-root, .pdf-report-root * {
        font-family: "CodexNotoSansMyanmar", "Noto Sans Myanmar", "Myanmar Text", "Myanmar MN", "Myanmar Sangam MN", sans-serif;
      }
    </style>
    <div class="pdf-report-root">${html}</div>
  `;
  document.body.appendChild(host);

  let canvas: HTMLCanvasElement;
  try {
    await document.fonts?.load('400 16px "CodexNotoSansMyanmar"');
    await document.fonts?.ready;
    canvas = await html2canvas(host, {
      backgroundColor: "#ffffff",
      scale: 2,
      useCORS: true,
    });
  } finally {
    host.remove();
  }

  const pageWidth = doc.internal.pageSize.getWidth
    ? doc.internal.pageSize.getWidth()
    : (doc.internal.pageSize.width ?? 210);
  const pageHeight = doc.internal.pageSize.getHeight
    ? doc.internal.pageSize.getHeight()
    : (doc.internal.pageSize.height ?? 297);
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const pixelsPerMm = canvas.width / contentWidth;
  let sourceY = 0;
  let remainingHeight = canvas.height;
  let currentY = margin;
  let firstPage = true;

  while (remainingHeight > 0) {
    if (!firstPage) {
      doc.addPage();
      currentY = margin;
    }
    firstPage = false;

    const availableMm = pageHeight - margin - currentY;
    const sliceHeightPx = Math.min(
      remainingHeight,
      Math.max(1, Math.floor(availableMm * pixelsPerMm)),
    );

    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;
    const sliceContext = sliceCanvas.getContext("2d");
    if (!sliceContext) {
      throw new Error("Unable to render Myanmar PDF.");
    }
    sliceContext.drawImage(
      canvas,
      0,
      sourceY,
      canvas.width,
      sliceHeightPx,
      0,
      0,
      canvas.width,
      sliceHeightPx,
    );

    const renderHeightMm = sliceHeightPx / pixelsPerMm;
    doc.addImage(
      sliceCanvas.toDataURL("image/png"),
      "PNG",
      margin,
      currentY,
      contentWidth,
      renderHeightMm,
      undefined,
      "FAST",
    );

    sourceY += sliceHeightPx;
    remainingHeight -= sliceHeightPx;
  }
};
