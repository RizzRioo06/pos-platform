import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

function load(path, modules = {}, globals = {}) {
  const source = readFileSync(new URL("../src/" + path + ".ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    ...globals,
    require(name) {
      assert.ok(Object.hasOwn(modules, name), "Unexpected module " + name);
      return modules[name];
    },
  });
  return exports;
}

const { formatCurrency, formatReportAmount, formatPaymentAmount } = load("utils/format");
const tables = load("features/admin/lib/reportTables");

test("register totals, payment review and PDFs keep their respective amount formats", () => {
  assert.equal(formatCurrency(-1250.5), "-฿1,250.5");
  assert.equal(formatCurrency(0), "฿0");
  assert.equal(formatCurrency(5, "USD"), "$5");
  assert.equal(formatCurrency(5, "invalid"), "฿5");
  assert.match(formatPaymentAmount(1250.5), /^THB\s*1,250\.5$/);
  assert.equal(formatReportAmount(1250.5), "THB 1,250.50");
  assert.equal(formatReportAmount(-7), "THB -7.00");
});

test("daily and period staff tables preserve totals and escape shop text in both languages", () => {
  const row = {
    menuItem: "<Test> & 'tea'",
    date: "2026-12-28",
    quantity: 2,
    unitPrice: 1.25,
    totalPrice: 2.5,
  };
  const labels = tables.REPORT_LABELS;
  assert.deepEqual(Object.keys(labels.EN).sort(), Object.keys(labels.MM).sort());
  for (const language of ["EN", "MM"]) {
    for (const daily of [true, false]) {
      const table = tables.buildStaffConsumptionTable(
        [row],
        labels[language],
        daily,
        formatReportAmount,
      );
      assert.equal(table.rows.at(-1).at(-1), "THB 2.50");
      assert.equal(table.rows[0][0], daily ? row.menuItem : row.date);
      const html = tables.buildHtmlTable(table.headers, table.rows);
      assert.doesNotMatch(html, /<Test>|undefined/);
      assert.match(html, /&lt;Test&gt; &amp; &#039;tea&#039;/);
    }
  }
});

test("a failed PDF raster render removes the temporary document and keeps demo labeling", async () => {
  const dom = new JSDOM("<body></body>");
  const events = [];
  const pdf = load(
    "features/admin/lib/reportPdf",
    {
      "../../../config/runtime": { deployment: { demoMode: true } },
      "../../../demo/report": { stampDemoReport: (_doc, demo) => events.push(demo) },
      "../../../utils/fileDownload": { saveBlobAsFile: (_blob, name) => events.push(name) },
      html2canvas: {
        __esModule: true,
        default: async () => {
          throw Error("Capture failed");
        },
      },
    },
    { document: dom.window.document },
  );
  try {
    await assert.rejects(pdf.renderHtmlReportToPdf({}, "Test"), /Capture failed/);
    assert.equal(dom.window.document.body.childElementCount, 0);
    await pdf.downloadReportPdf({ output: () => ({}) }, "report.pdf");
    assert.deepEqual(events, [true, "DEMO_report.pdf"]);
  } finally {
    dom.window.close();
  }
});

test("API validation details are readable and never override a specific conflict message", () => {
  const { getErrorMessage } = load("utils/errors", {
    axios: { __esModule: true, default: { isAxiosError: () => true } },
  });
  const show = (data) => getErrorMessage({ response: { data } }, "Try again");
  assert.equal(
    show({ message: "Validation error", errors: [null, "Enter an amount"] }),
    "Enter an amount",
  );
  assert.equal(show({ message: "Stock changed", errors: ["Invalid"] }), "Stock changed");
  assert.equal(show({ message: {}, errors: [{}, null] }), "Try again");
});
