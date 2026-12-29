// Read-only preflight for a package made from HEAD. Examine product paths only.
// Never print unrelated working filenames or read the contents of untracked files.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyMigrations } from "../backend_pos/prisma/verify-migrations.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const migrationPath = "backend_pos/prisma/migrations";
const scope = [
  "backend_pos",
  "frontend_pos",
  "scripts",
  "docs",
  ".github/workflows",
  "deploy",
  "README.md",
  "LICENSE",
  "SOURCE_PROVENANCE.md",
  ".gitattributes",
  ".gitignore",
  ".env.example",
  ".env.test.example",
  "package*.json",
  "compose*.yml",
  "docker-compose.yml",
  ":(exclude)**/uploads/**",
  ":(exclude)**/backups/**",
];

function paths(...args) {
  const result = execFileSync("git", ["--no-optional-locks", ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return result.split("\0").filter(Boolean);
}

export function reviewHead(names, committed, pending) {
  const inHead = new Set(committed);
  const missing = names.filter(
    (name) => !inHead.has(migrationPath + "/" + name + "/migration.sql"),
  );
  const issues = [];
  if (missing.length)
    issues.push(
      "Missing from HEAD (" + missing.length + " migrations):\n  " + missing.join("\n  "),
    );
  if (pending.length)
    issues.push(
      pending.length +
        " product files differ from HEAD or are untracked. Review the source checklist before packaging.",
    );
  return issues;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  try {
    const names = verifyMigrations();
    const committed = paths("ls-tree", "-r", "-z", "--name-only", "HEAD", "--", migrationPath);
    const pending = [
      ...paths(
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--name-only",
        "-z",
        "HEAD",
        "--",
        ...scope,
      ),
      ...paths("ls-files", "--others", "--exclude-standard", "-z", "--", ...scope),
    ];
    const issues = reviewHead(names, committed, pending);
    if (issues.length) {
      console.error(issues.join("\n"));
      process.exitCode = 1;
    } else {
      console.log(
        "Product source matches HEAD, including " + names.length + " checked migrations.",
      );
    }
  } catch (error) {
    console.error(
      error.cmd ? "Cannot verify HEAD. Run from a product Git checkout." : error.message,
    );
    process.exitCode = 1;
  }
}
