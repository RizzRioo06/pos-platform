import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const backendRequire = createRequire(resolve(root, "backend_pos/package.json"));
const frontendRequire = createRequire(resolve(root, "frontend_pos/package.json"));
const { parse } = backendRequire("dotenv");
const { io } = frontendRequire("socket.io-client");
const values = parse(readFileSync(resolve(root, "backend_pos/.env")));
const database = new URL(values.DATABASE_URL);
if (
  values.NODE_ENV !== "development" ||
  values.HOST !== "127.0.0.1" ||
  values.PORT !== "4000" ||
  database.hostname !== "127.0.0.1" ||
  database.port !== "55432" ||
  database.pathname !== "/pos_local"
) {
  throw new Error(
    "Refusing smoke test: expected generated loopback-only development configuration.",
  );
}
const child = spawn(process.execPath, ["dist/src/server.js"], {
  cwd: resolve(root, "backend_pos"),
  env: { ...process.env, ...values },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stderr.on("data", () => {});
const clients = [];
try {
  await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(new Error("Local API did not become ready")), 10000);
    child.once("error", reject);
    child.once("exit", () => {
      clearTimeout(timer);
      reject(
        new Error("Local API exited before readiness; check port 4000 and local configuration"),
      );
    });
    child.stdout.on("data", (data) => {
      if (String(data).includes("Server running at")) {
        clearTimeout(timer);
        done();
      }
    });
  });
  const base = "http://127.0.0.1:4000";
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).data.status, "healthy");
  const runtime = await fetch(`${base}/api/v1/runtime`);
  assert.equal(runtime.status, 200);
  assert.deepEqual((await runtime.json()).data, { demoMode: false });
  assert.equal(runtime.headers.get("cache-control"), "no-store");
  const menu = await fetch(`${base}/api/v1/menu`, { headers: { Origin: values.PUBLIC_BASE_URL } });
  assert.equal(menu.status, 200);
  assert.equal(menu.headers.get("access-control-allow-origin"), values.PUBLIC_BASE_URL);
  assert.ok(Array.isArray((await menu.json()).data));
  const profile = await fetch(`${base}/api/v1/settings/shop`);
  assert.equal(profile.status, 200);
  const publicProfile = (await profile.json()).data;
  for (const key of [
    "wifiSsid",
    "wifiPassword",
    "taxId",
    "receiptHeader",
    "receiptFooter",
    "publishGuestWifi",
  ]) {
    assert.equal(key in publicProfile, false);
  }
  assert.equal(profile.headers.get("cache-control"), "no-store");
  const qr = await fetch(`${base}/api/v1/qr/shop?baseUrl=https://attacker.example.test`);
  assert.equal(qr.status, 400);
  const protectedRoute = await fetch(`${base}/api/v1/print-jobs`);
  assert.equal(protectedRoute.status, 401);
  for (const namespace of ["customer", "staff"]) {
    await new Promise((done, reject) => {
      const socket = io(`${base}/${namespace}`, {
        transports: ["websocket"],
        reconnection: false,
        timeout: 3000,
      });
      clients.push(socket);
      socket.on("connect", () =>
        namespace === "customer"
          ? done()
          : reject(new Error("Unauthenticated staff socket accepted")),
      );
      socket.on("connect_error", () =>
        namespace === "staff" ? done() : reject(new Error("Customer socket failed")),
      );
    });
  }
  console.log(
    "PASS: local API, database read, public-profile privacy, CORS, QR restrictions, staff authorization, and customer/staff Socket.IO boundaries.",
  );
} finally {
  for (const socket of clients) socket.disconnect();
  child.kill("SIGTERM");
  await new Promise((done) => {
    if (child.exitCode !== null) return done();
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done();
    }, 3000);
    child.once("exit", () => {
      clearTimeout(timer);
      done();
    });
  });
}
