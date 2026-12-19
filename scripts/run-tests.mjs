import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(root, "backend_pos/package.json"));
const { parse } = require("dotenv");
const unit = process.argv.includes("--unit"),
  api = process.argv.includes("--api");
const coverage = process.argv.includes("--coverage");
const kitchen = process.argv.includes("--kitchen");
const backendOnly = process.argv.includes("--backend") || coverage || kitchen;
const envFile = resolve(root, "backend_pos/.env.test");
if (!unit && !existsSync(envFile))
  throw new Error("Run npm run setup:local and prepare the isolated test database first.");
const values = existsSync(envFile) ? parse(readFileSync(envFile)) : {};
const env = {
  ...process.env,
  ...values,
  NODE_ENV: "test",
  REDIS_URL: "",
  DATABASE_URL: values.DATABASE_URL || "postgresql://unit_test:unused@127.0.0.1:1/pos_unit_test",
  JWT_SECRET: values.JWT_SECRET || randomBytes(32).toString("hex"),
};
const url = new URL(env.DATABASE_URL);
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
  !/(?:^|[_-])test(?:[_-]|$)/i.test(url.pathname.slice(1))
) {
  throw new Error("Refusing tests: .env.test must select a loopback PostgreSQL test database.");
}
const backend = spawnSync(
  kitchen ? process.execPath : "npm",
  kitchen
    ? ["--test", "-r", "ts-node/register/transpile-only", "tests/api/kitchenService.test.ts"]
    : ["run", unit ? "test:unit" : api ? "test:api" : coverage ? "test:coverage" : "test"],
  {
    cwd: resolve(root, "backend_pos"),
    env,
    stdio: "inherit",
  },
);
if (backend.status !== 0) process.exit(backend.status || 1);
if (!unit && !api && !backendOnly) {
  const frontend = spawnSync("npm", ["test"], {
    cwd: resolve(root, "frontend_pos"),
    stdio: "inherit",
  });
  process.exit(frontend.status ?? 1);
}
