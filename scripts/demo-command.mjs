import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { demoLanOverrides } from "./demo-lan.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(root, "backend_pos/package.json"));
const { parse } = require("dotenv");
const { assertDemoTarget } = (() => {
  process.env.TS_NODE_PROJECT = resolve(root, "backend_pos/tsconfig.json");
  require("ts-node/register/transpile-only");
  return require(resolve(root, "backend_pos/src/demo/target.ts"));
})();
const backend = resolve(root, "backend_pos");
let values = parse(readFileSync(resolve(backend, ".env.demo")));
assertDemoTarget(values, backend);
const [action, ...extra] = process.argv.slice(2);
let frontendValues = {};
if (process.env.DEMO_LAN_HOST && ["api", "web"].includes(action)) {
  const overrides = demoLanOverrides(process.env.DEMO_LAN_HOST);
  values = { ...values, ...overrides.backend };
  assertDemoTarget(values, backend);
  frontendValues = {
    ...parse(readFileSync(resolve(root, "frontend_pos/.env.demo.local"))),
    ...overrides.frontend,
  };
}
const commands = {
  migrate: ["npm", ["run", "prisma:deploy"], backend],
  seed: [
    process.execPath,
    ["-r", "ts-node/register/transpile-only", "prisma/demo/cli.ts", "seed", ...extra],
    backend,
  ],
  reset: [
    process.execPath,
    ["-r", "ts-node/register/transpile-only", "prisma/demo/cli.ts", "reset", ...extra],
    backend,
  ],
  api: [process.execPath, ["-r", "ts-node/register/transpile-only", "src/server.ts"], backend],
  web: [
    "npm",
    ["run", "dev", "--", "--mode", "demo", ...(process.env.DEMO_LAN_HOST ? ["--force"] : [])],
    resolve(root, "frontend_pos"),
  ],
};
if (!commands[action]) throw new Error("Unknown demo command.");
const [command, args, cwd] = commands[action];
// dotenv never replaces these explicitly supplied process values with the normal .env.
const env =
  action === "web" ? { ...process.env, ...frontendValues } : { ...process.env, ...values };
const child = spawn(command, args, { cwd, env, stdio: "inherit" });
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => child.kill(signal));
child.once("error", () => {
  console.error("Could not start the local demo command.");
  process.exit(1);
});
child.once("exit", (code) => process.exit(code ?? 1));
