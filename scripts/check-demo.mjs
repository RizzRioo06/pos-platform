// Preflight the running loopback demo. No seed, login, provider or print requests.
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const backend = resolve(root, "backend_pos");
const require = createRequire(resolve(backend, "package.json"));
process.env.TS_NODE_PROJECT = resolve(backend, "tsconfig.json");
require("ts-node/register/transpile-only");
const { readDeployment } = require("./src/config/deployment");
const { DEMO_OWNER, DEMO_DATABASE } = require("./src/demo/target");
const { Client } = require("pg");
const { parse } = require("dotenv");
const api = "http://127.0.0.1:4002";
const web = "http://127.0.0.1:5175";

let step = "verify the local demo configuration";
function check(condition) {
  if (!condition) throw new Error(step);
}

async function get(origin, path, status = 200) {
  step = `read ${path} on ${origin} (expected HTTP ${status})`;
  const response = await fetch(origin + path, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: { Origin: web },
  });
  check(response.status === status);
  return response;
}

async function run() {
  const config = readDeployment(parse(readFileSync(resolve(backend, ".env.demo"))), backend);
  const frontend = parse(readFileSync(resolve(root, "frontend_pos/.env.demo.local")));
  check(
    config.DEMO_MODE &&
      config.NODE_ENV === "development" &&
      config.DEPLOYMENT_ID === "pos-platform-demo" &&
      config.HOST === "127.0.0.1" &&
      config.PUBLIC_BASE_URL === web &&
      frontend.VITE_DEMO_MODE === "true" &&
      frontend.VITE_DEPLOYMENT_ID === config.DEPLOYMENT_ID &&
      frontend.VITE_API_BASE_URL === api &&
      frontend.VITE_SOCKET_URL === api &&
      frontend.VITE_CUSTOMER_BASE_URL === web,
  );
  step = "match the demo uploads with the running demo database";
  const marker = JSON.parse(readFileSync(resolve(backend, config.UPLOAD_DIR, ".demo-owner.json")));
  check(marker.owner === DEMO_OWNER && marker.database === DEMO_DATABASE && marker.generation);
  const db = new Client({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: 4000,
    statement_timeout: 5000,
  });
  try {
    await db.connect();
    await db.query("BEGIN READ ONLY");
    const state = await db.query(
      'SELECT 1 FROM "DemoState" WHERE id=$1 AND owner=$2 AND generation=$3 AND current_database()=$4',
      ["workspace", DEMO_OWNER, marker.generation, DEMO_DATABASE],
    );
    check(state.rowCount === 1);
    step = "verify migrations (see docs/PHASE35_READINESS.md before upgrading)";
    const names = readdirSync(resolve(backend, "prisma/migrations"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const { rows } = await db.query(
      "SELECT migration_name, finished_at FROM _prisma_migrations WHERE rolled_back_at IS NULL",
    );
    const applied = new Set(rows.filter((row) => row.finished_at).map((row) => row.migration_name));
    check(
      names.length > 0 && rows.length === names.length && names.every((name) => applied.has(name)),
    );
    console.log(`PASS: demo ownership, uploads and ${names.length} migrations verified.`);
    step = "inspect outstanding payment and receipt requests";
    const {
      rows: [pending],
    } = await db.query(`
      SELECT (SELECT count(*) FROM "StripePayment" WHERE "activeOrderId" IS NOT NULL) AS checkouts,
        (SELECT count(*) FROM "PrintJob" WHERE "printType"='RECEIPT'
         AND status NOT IN ('PRINTED','CANCELLED')) AS receipts`);
    console.log(
      `Review before testing: ${pending.checkouts} unresolved checkout(s), ${pending.receipts} unfinished receipt(s).`,
    );
    await db.query("ROLLBACK");
  } finally {
    await db.end();
  }
  const runtime = (await (await get(api, "/api/v1/runtime")).json()).data;
  check(
    runtime.demoMode &&
      runtime.deploymentId === config.DEPLOYMENT_ID &&
      runtime.generation === marker.generation &&
      Boolean(runtime.stripeSandbox) === Boolean(config.stripe),
  );
  const menu = await get(api, "/api/v1/customer/menu");
  check(menu.headers.get("access-control-allow-origin") === web);
  check(Array.isArray((await menu.json()).data.items));
  await get(api, "/api/v1/settings/ordering", 401);
  for (const path of ["/login", "/waiter"]) {
    const page = await get(web, path);
    check(
      page.headers.get("content-type")?.includes("text/html") &&
        (await page.text()).includes('id="root"'),
    );
  }
  console.log("PASS: demo API, customer menu, staff access boundary and web entry pages.");
  console.log(
    `Stripe test mode: ${runtime.stripeSandbox ? "configured" : "off"}. No provider calls made.`,
  );
}

run().catch(() => {
  // Never print configuration, provider references or API responses.
  console.error(`Demo check failed. Could not ${step}.`);
  process.exitCode = 1;
});
