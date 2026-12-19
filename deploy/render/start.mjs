import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGateway } from "../../frontend_pos/scripts/hosted-gateway.mjs";
import { renderConfiguration, injectDeployment } from "./config.mjs";
import { prepareRenderDemo } from "./bootstrap.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const backend = path.join(root, "backend_pos");
const require = createRequire(path.join(backend, "package.json"));
const { Pool } = require("pg");
let server,
  api,
  healthPool,
  stopping = false,
  ready = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  ready = false;
  server?.close();
  server?.closeAllConnections();
  api?.kill("SIGTERM");
  await healthPool?.end().catch(() => {});
  setTimeout(() => process.exit(code), 1500).unref();
  process.exitCode = code;
}
try {
  const config = renderConfiguration(process.env);
  healthPool = new Pool({
    connectionString: config.appUrl,
    max: 1,
    connectionTimeoutMillis: 2000,
    query_timeout: 2000,
    idleTimeoutMillis: 5000,
  });
  healthPool.on("error", () => {
    ready = false;
  });
  server = createGateway({
    origin: config.origin,
    password: config.accessPassword,
    secret: config.cookieSecret,
    publicEntry: true,
    upstream: "http://127.0.0.1:4000",
    webRoot: path.join(root, "frontend_pos/dist"),
    transformIndex: (html) => injectDeployment(html, config.origin),
    healthCheck: async () => {
      if (!ready || stopping) return false;
      await healthPool.query("SELECT 1");
      return (await fetch("http://127.0.0.1:4000/health", { signal: AbortSignal.timeout(2000) }))
        .ok;
    },
  });
  server.listen(config.port, "0.0.0.0", () =>
    console.log("Temporary public Render demo gateway is listening."),
  );
  server.on("error", () => void stop(1));
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void stop(0));
  await prepareRenderDemo(config);
  api = spawn(process.execPath, ["dist/src/server.js"], {
    cwd: backend,
    env: { ...config.apiEnv, PATH: process.env.PATH, TZ: "UTC" },
    stdio: "inherit",
  });
  api.once("error", () => void stop(1));
  api.once("exit", (code) => {
    if (!stopping) void stop(code || 1);
  });
  for (let attempt = 0; attempt < 100 && !stopping; attempt++) {
    try {
      if ((await fetch("http://127.0.0.1:4000/health", { signal: AbortSignal.timeout(500) })).ok) {
        ready = true;
        break;
      }
    } catch {
      /* Wait for the local API. */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!ready) throw new Error("Local demo API failed readiness.");
  console.log(
    "Temporary Render demo ready. Uploads are ephemeral; the free database has a limited lifetime.",
  );
} catch {
  console.error(
    "Render demo startup refused. Check dedicated resources, generated credentials and logs; secret details withheld.",
  );
  await stop(1);
}
