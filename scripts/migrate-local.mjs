import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(root, "backend_pos/package.json"));
const { parse } = require("dotenv");
const test = process.argv.includes("--test");
const values = parse(
  readFileSync(resolve(root, test ? "backend_pos/.env.test" : "backend_pos/.env")),
);
const url = new URL(values.DATABASE_URL);
const database = test ? "pos_platform_test" : "pos_local";
const port = test ? "55433" : "55432";
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== port ||
  url.pathname !== `/${database}` ||
  values.NODE_ENV !== (test ? "test" : "development")
) {
  throw new Error("Refusing migration: expected the generated local product database and port.");
}
console.log(
  `Applying migrations to the isolated ${test ? "test" : "development"} database; credentials withheld.`,
);
const result = spawnSync("npm", ["run", "prisma:deploy"], {
  cwd: resolve(root, "backend_pos"),
  env: { ...process.env, ...values },
  stdio: "inherit",
});
process.exit(result.status ?? 1);
