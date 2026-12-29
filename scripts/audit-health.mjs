// Read-only review signals. Never load application modules or their environment.
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ts = createRequire(join(root, "frontend_pos/package.json"))("typescript");

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(file);
    else if (entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts"))
      yield file;
  }
}

function inspect(file) {
  const tree = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  let explicitAny = 0;
  const imports = new Set();
  function visit(node) {
    if (node.kind === ts.SyntaxKind.AnyKeyword) explicitAny++;
    let specifier;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      specifier = node.moduleSpecifier;
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      specifier = node.arguments[0];
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      specifier = node.argument.literal;
    }
    if (specifier && ts.isStringLiteralLike(specifier) && specifier.text.startsWith(".")) {
      imports.add(resolve(dirname(file), specifier.text).replace(/\.[jt]sx?$/, ""));
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return { file, explicitAny, imports };
}

// Follow literal relative imports, including type-only edges and lazy routes.
// Other entry points (tests, CLIs, native integration) need manual review.
for (const [project, entry] of [
  ["backend_pos", "server.ts"],
  ["frontend_pos", "main.tsx"],
]) {
  const src = join(root, project, "src");
  const rows = [...sources(src)].sort().map(inspect);
  const modules = new Map(rows.map((row) => [row.file.replace(/\.tsx?$/, ""), row]));
  const start = modules.get(join(src, entry).replace(/\.tsx?$/, ""));
  if (!start) throw new Error("Missing entry point " + entry);
  const reachable = new Set([start]);
  for (const row of reachable) {
    for (const path of row.imports) {
      const target = modules.get(path) ?? modules.get(join(path, "index"));
      if (target) reachable.add(target);
    }
  }

  const typed = rows.filter((row) => row.explicitAny > 0);
  const count = typed.reduce((sum, row) => sum + row.explicitAny, 0);
  console.log(
    project,
    rows.length,
    "source files,",
    count,
    "explicit any types in",
    typed.length,
    "files",
  );
  for (const row of typed.sort((a, b) => b.explicitAny - a.explicitAny).slice(0, 5))
    console.log(" ", row.explicitAny, relative(src, row.file));
  console.log("Review only — outside the relative import graph from", entry);
  for (const row of rows.filter((item) => !reachable.has(item)))
    console.log(" ", relative(src, row.file));
  if (reachable.size === rows.length) console.log("  none");
}
