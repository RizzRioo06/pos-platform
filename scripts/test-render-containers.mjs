// Disposable local Render emulation: never loads operator environments or uses public DNS.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { io } = createRequire(join(root, "frontend_pos/package.json"))("socket.io-client");
const project = `pos-render-test-${randomBytes(4).toString("hex")}`;
const image = `${project}:local`,
  db = `${project}-db`,
  app = `${project}-app`,
  alias = `dpg-${randomBytes(6).toString("hex")}-a`;
const directory = mkdtempSync(join(tmpdir(), "pos-render-test-"));
const env = { ...process.env };
for (const key of Object.keys(env)) if (/^(COMPOSE_|DEMO_|RENDER_)/.test(key)) delete env[key];
const docker = (args, optional = false) => {
  const result = spawnSync("docker", args, {
    cwd: root,
    env,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (!optional && result.status !== 0) {
    console.error(String(result.stderr || result.stdout).replace(/[a-f0-9]{40,}/g, "[withheld]"));
    throw Error("Local disposable Render test operation failed.");
  }
  return result.stdout;
};
const context = JSON.parse(docker(["context", "inspect"]));
assert.ok(context[0].Endpoints.docker.Host.startsWith("unix://"));
assert.ok(!env.DOCKER_HOST || env.DOCKER_HOST.startsWith("unix://"));
const reserve = http.createServer();
reserve.listen(0, "127.0.0.1");
await once(reserve, "listening");
const port = reserve.address().port;
await new Promise((done) => reserve.close(done));
const origin = "https://pos-render-test.onrender.com";
const password = randomBytes(32).toString("hex"),
  access = randomBytes(32).toString("hex");
function file(name, values) {
  const path = join(directory, name);
  writeFileSync(
    path,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(""),
    { mode: 0o600 },
  );
  return path;
}
const dbEnv = file("db.env", {
  POSTGRES_DB: "pos_platform_render_demo",
  POSTGRES_USER: "pos_render_owner",
  POSTGRES_PASSWORD: password,
});
const appEnv = file("app.env", {
  RENDER: "true",
  RENDER_SERVICE_ID: "srv-disposabletest",
  RENDER_EXTERNAL_URL: origin,
  PORT: "10000",
  RENDER_DATABASE_URL: `postgresql://pos_render_owner:${password}@${alias}:5432/pos_platform_render_demo`,
  JWT_SECRET: randomBytes(32).toString("hex"),
  DEMO_APP_DB_SECRET: randomBytes(32).toString("hex"),
  DEMO_COOKIE_SECRET: randomBytes(32).toString("hex"),
  DEMO_ACCESS_PASSWORD: access,
});
let cookie = "";
function request(
  path,
  { method = "GET", data, token, gated = true, contentType = "application/json" } = {},
) {
  const body =
    data === undefined
      ? null
      : Buffer.isBuffer(data)
        ? data
        : Buffer.from(contentType === "application/json" ? JSON.stringify(data) : data);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method,
        timeout: 5000,
        headers: {
          Host: "pos-render-test.onrender.com",
          Origin: origin,
          "X-Forwarded-Proto": "https",
          ...(gated && cookie ? { Cookie: cookie } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { "Content-Type": contentType, "Content-Length": body.length } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const buffer = Buffer.concat(chunks),
            text = buffer.toString();
          let json;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json, buffer });
        });
      },
    );
    req.on("timeout", () => req.destroy(Error("Local readiness timeout")));
    req.on("error", reject);
    req.end(body);
  });
}
async function waitForReady() {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await request("/health")).status === 200) return;
    } catch {
      /* Booting. */
    }
    if (
      attempt % 5 === 0 &&
      docker(["inspect", "--format", "{{.State.Running}}", app], true).trim() === "false"
    )
      break;
    await new Promise((done) => setTimeout(done, 1000));
  }
  console.error(
    docker(["logs", "--tail", "35", app], true).replace(/[a-f0-9]{40,}/g, "[withheld]"),
  );
  throw Error("Disposable Render instance failed readiness.");
}
function startApp() {
  docker([
    "run",
    "-d",
    "--name",
    app,
    "--memory=512m",
    "--cpus=1",
    "--network",
    project,
    "--env-file",
    appEnv,
    "-p",
    `127.0.0.1:${port}:10000`,
    image,
  ]);
}
try {
  console.log("Building the Render image for a disposable local test…");
  docker(["build", "-f", "deploy/render/Dockerfile", "-t", image, "."]);
  docker(["network", "create", project]);
  docker([
    "run",
    "-d",
    "--name",
    db,
    "--network",
    project,
    "--network-alias",
    alias,
    "--env-file",
    dbEnv,
    "postgres:16-alpine",
  ]);
  for (let i = 0; i < 40; i++) {
    const result = spawnSync(
      "docker",
      [
        "exec",
        db,
        "pg_isready",
        "-h",
        "127.0.0.1",
        "-U",
        "pos_render_owner",
        "-d",
        "pos_platform_render_demo",
      ],
      { env, stdio: "ignore" },
    );
    if (result.status === 0) break;
    await new Promise((done) => setTimeout(done, 500));
  }
  startApp();
  await waitForReady();
  assert.equal((await request("/api/v1/runtime", { gated: false })).status, 401);
  assert.equal((await request("/admin/kitchen", { gated: false })).status, 303);
  const entrance = await request("/_demo/access", { gated: false });
  assert.equal(entrance.status, 200);
  assert.ok(entrance.text.includes("Enter demo"));
  assert.equal(entrance.text.includes('type="password"'), false);
  const gate = await request("/_demo/access", {
    method: "POST",
    data: "action=enter",
    contentType: "application/x-www-form-urlencoded",
  });
  assert.equal(gate.status, 303);
  assert.equal(gate.headers.location, "/login");
  cookie = gate.headers["set-cookie"][0].split(";")[0];
  assert.equal((await request("/api/v1/kitchen/board")).status, 401);
  const html = await request("/admin/kitchen");
  assert.equal(html.status, 200);
  assert.ok(html.text.includes("pos-render-deployment"));
  assert.ok(html.text.includes(origin));
  assert.equal(html.text.includes("pos-platform-demo.onrender.com"), false);
  const runtime = (await request("/api/v1/runtime")).json.data;
  assert.equal(runtime.deploymentId, "pos-platform-render-demo");
  assert.equal(runtime.demoMode, true);
  const login = (
    await request("/api/v1/auth/login", {
      method: "POST",
      data: { email: "admin@pos.com", password: "admin123@" },
    })
  ).json;
  const token = login.data.token;
  assert.ok(token);
  const settings = (await request("/api/v1/kitchen/settings", { token })).json.data;
  assert.equal(settings.mode, "SCREEN");
  const menus = (await request("/api/v1/menu")).json.data;
  assert.equal(menus.length, 15);
  const menu = menus.find(
    (item) =>
      item.isAvailable && !item.allowModifiers && (!item.hasStockTracking || item.stock > 2),
  );
  assert.ok(menu);
  const created = await request("/api/v1/orders/manual", {
    method: "POST",
    token,
    data: {
      orderType: "TAKEAWAY",
      customerName: "Fictional Render trial",
      items: [{ menuItemId: menu.id, quantity: 1, customerNote: "Test kitchen workflow" }],
    },
  });
  assert.equal(created.status, 201);
  const order = created.json.data;
  const board = (await request("/api/v1/kitchen/board", { token })).json.data;
  const ticket = board.active.find((entry) => entry.orderId === order.id);
  assert.ok(ticket);
  assert.equal(
    (
      await request(`/api/v1/kitchen/tickets/${ticket.id}`, {
        method: "PATCH",
        token,
        data: { version: ticket.version, action: "PREPARING" },
      })
    ).status,
    200,
  );
  const socket = io(`http://127.0.0.1:${port}/staff`, {
    transports: ["websocket"],
    reconnection: false,
    timeout: 5000,
    auth: { token },
    extraHeaders: {
      Host: "pos-render-test.onrender.com",
      Origin: origin,
      Cookie: cookie,
      "X-Forwarded-Proto": "https",
    },
  });
  try {
    await new Promise((done, reject) => {
      socket.once("connect", done);
      socket.once("connect_error", reject);
    });
  } finally {
    socket.disconnect();
  }
  const role = docker([
    "exec",
    db,
    "psql",
    "-U",
    "pos_render_owner",
    "-d",
    "pos_platform_render_demo",
    "-Atc",
    "SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication FROM pg_roles WHERE rolname='pos_render_demo'",
  ]);
  assert.equal(role.trim(), "f|f|f|f");
  console.log(
    "PASS: password-free demo entry, session-protected frontend, runtime injection, staff login, kitchen progress, live socket and restricted app role.",
  );
  const boundary = "PosRenderUploadBoundary";
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6cQAAAAASUVORK5CYII=",
    "base64",
  );
  const multipart = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="fictional.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    png,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const upload = await request("/api/v1/uploads/image", {
    method: "POST",
    token,
    data: multipart,
    contentType: `multipart/form-data; boundary=${boundary}`,
  });
  assert.equal(upload.status, 200);
  const imageUrl = upload.json.data.url;
  assert.equal((await request(imageUrl)).status, 200);
  docker(["rm", "-f", app]);
  startApp();
  await waitForReady();
  const restarted = (await request("/api/v1/runtime")).json.data;
  assert.equal(restarted.generation, runtime.generation);
  assert.equal((await request(`/api/v1/orders/${order.id}`, { token })).status, 200);
  assert.equal(
    (await request("/api/v1/kitchen/board", { token })).json.data.active.find(
      (entry) => entry.id === ticket.id,
    ).status,
    "PREPARING",
  );
  assert.equal((await request("/uploads/menu/demo/menu-002.jpg")).status, 200);
  assert.equal((await request(imageUrl)).status, 404);
  console.log(
    "PASS: ephemeral restart preserves database, kitchen progress and generation, restores fixtures, and honestly loses custom uploads.",
  );
  docker(["stop", db]);
  let down = false;
  try {
    down = (await request("/health")).status !== 200;
  } catch {
    down = true;
  }
  assert.equal(down, true);
  console.log("PASS: health no longer reports success after database failure.");
} finally {
  docker(["rm", "-f", app], true);
  docker(["rm", "-f", db], true);
  docker(["network", "rm", project], true);
  docker(["image", "rm", image], true);
  rmSync(directory, { recursive: true, force: true });
}
