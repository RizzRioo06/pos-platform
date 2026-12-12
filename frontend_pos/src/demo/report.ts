export interface DemoReportDocument {
  internal: { pageSize: { height: number } };
  getNumberOfPages(): number;
  setPage(page: number): void;
  setFontSize(size: number): void;
  setTextColor(red: number, green: number, blue: number): void;
  text(value: string, x: number, y: number): void;
}
export function stampDemoReport(doc: DemoReportDocument, enabled: boolean) {
  if (!enabled) return;
  for (let page = 1; page <= doc.getNumberOfPages(); page++) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(150, 70, 0);
    doc.text("DEMO - FICTIONAL DATA - SIMULATED PAYMENTS", 14, doc.internal.pageSize.height - 6);
  }
}
