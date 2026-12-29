// Read-only check of product runtime source. No database, network, or reference checkout.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative, sep } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const files = [];
function collect(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(path);
    else if (entry.isFile() && /\.(tsx?|jsx?|java|kt)$/.test(entry.name)) {
      const source = readFileSync(path, "utf8");
      files.push({
        path: relative(root, path).split(sep).join("/"),
        source,
        lines: source.trimEnd().split("\n").length,
      });
    }
  }
}
for (const dir of [
  "backend_pos/src",
  "frontend_pos/src",
  "frontend_pos/android/app/src/main/java",
]) {
  collect(join(root, dir));
}

// Only these precise expressions are required for older printers and bridges.
const compatibility = new Map([
  ["frontend_pos/src/utils/mediumAppPrinter.ts", 'appName.includes("ahnyar")'],
  ["frontend_pos/src/utils/printOrder.ts", String.raw`[^\x20-\x7E\n฿]`],
  ["frontend_pos/src/utils/bluetoothPrinter.ts", 'character === "฿"'],
]);
const issues = [];
for (const { path, source } of files) {
  const exception = compatibility.get(path);
  const text = exception ? source.replace(exception, "") : source;
  for (const [index, line] of text.split("\n").entries()) {
    const report = (reason) => issues.push(path + ":" + (index + 1) + " " + reason);
    if (/ahnyar/i.test(line)) report("Check customer identity in runtime code");
    if (path !== "frontend_pos/src/utils/format.ts" && /\bTHB\b|฿/.test(line))
      report("Use the shared currency formatter or label");
    if (path !== "backend_pos/src/config/deployment.ts" && /Asia\/Bangkok/.test(line))
      report("Use the configured shop timezone");
    if (/^backend_pos\/src\/controllers\//.test(path) && /\bconsole\.error\(/.test(line))
      report("Forward errors through the shared API handler");
  }
}

console.log("Runtime files reviewed:", files.length);
console.log("Review candidates over 1,000 lines (informational)");
for (const row of files.filter((f) => f.lines > 1000).sort((a, b) => b.lines - a.lines))
  console.log(row.lines, row.path);

const colors = files.filter(
  (f) => f.path.startsWith("frontend_pos/src/") && /#[\da-f]{6}\b/i.test(f.source),
);
console.log("Web source files with six-digit hex colors (informational):", colors.length);
for (const folder of ["backend_pos", "frontend_pos"]) {
  const { dependencies } = JSON.parse(readFileSync(join(root, folder, "package.json"), "utf8"));
  const imports = new Set();
  for (const file of files.filter((f) => f.path.startsWith(folder + "/src/"))) {
    for (const match of file.source.matchAll(
      /(?:\bfrom\s*|\b(?:import|require)\s*\(?\s*)["']([^"']+)["']/g,
    )) {
      const specifier = match[1];
      imports.add(
        specifier
          .split("/")
          .slice(0, specifier.startsWith("@") ? 2 : 1)
          .join("/"),
      );
    }
  }
  // Android plugin registration and CLI invocation happen outside the web bundle.
  const tooling = new Set(["@capacitor/android", "@capacitor/cli"]);
  const candidates = Object.keys(dependencies).filter(
    (name) => !imports.has(name) && !tooling.has(name),
  );
  console.log(
    folder,
    "dependencies without direct runtime imports (review only):",
    candidates.join(", ") || "none",
  );
}
if (issues.length) {
  console.error(issues.join("\n"));
  process.exitCode = 1;
} else console.log("Runtime identity, currency, timezone and controller checks passed.");
