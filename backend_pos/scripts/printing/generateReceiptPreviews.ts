import fs from "node:fs";
import path from "node:path";
import { formatKitchenReceiptText, sampleReceiptPayloads } from "./receiptFormatter";

const outDirArg = process.argv.includes("--out-dir")
  ? process.argv[process.argv.indexOf("--out-dir") + 1]
  : undefined;
const outDir = outDirArg ?? "simulated-prints/previews";

fs.mkdirSync(outDir, { recursive: true });

for (const [name, payload] of Object.entries(sampleReceiptPayloads)) {
  const language = name === "burmese" ? "MM" : name === "thai" ? "TH" : "EN";
  const text = formatKitchenReceiptText(payload, { language, paperSize: "80mm" });
  fs.writeFileSync(path.join(outDir, `${name}.txt`), text, "utf8");
  fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(payload, null, 2), "utf8");
  console.log(JSON.stringify({ event: "receipt_preview_written", name, language, path: path.join(outDir, `${name}.txt`) }));
}
