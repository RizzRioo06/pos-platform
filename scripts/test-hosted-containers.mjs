// Disposable local container acceptance. Never uses operator config, existing databases or DNS.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, openSync, closeSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { configuration, nginxConfig, root } from "./hosting.mjs";
import { createRequire } from "node:module";
const require = createRequire(join(root, "frontend_pos/package.json"));
const { io } = require("socket.io-client");
const backendRequire = createRequire(join(root, "backend_pos/package.json"));
const QRCode = backendRequire("qrcode");
const project = `pos-platform-hosted-test-${randomBytes(4).toString("hex")}`;
const directory = mkdtempSync(join(tmpdir(), "pos-hosted-containers-"));
const file = join(directory, "compose.env");
const environment = { ...process.env };
for (const key of Object.keys(environment))
  if (key.startsWith("COMPOSE_") || key.startsWith("DEMO_") || key === "RELEASE_TAG")
    delete environment[key];
function docker(args, { quiet = false, expectedFailure = false, input, output } = {}) {
  const result = spawnSync("docker", args, {
    cwd: root,
    env: environment,
    stdio: [input ?? "inherit", output ?? (quiet ? "pipe" : "inherit"), quiet ? "pipe" : "inherit"],
    ...(quiet ? { encoding: "utf8" } : {}),
  });
  if (!expectedFailure && result.status !== 0) {
    const details = String(result.stderr || "")
      .replace(/[a-f0-9]{48,}/g, "[redacted]")
      .replace(/postgresql:\/\/[^\s]+/g, "[database URL withheld]");
    const output = String(result.stdout || "")
      .replace(/[a-f0-9]{48,}/g, "[redacted]")
      .replace(/postgresql:\/\/[^\s]+/g, "[database URL withheld]");
    assert.fail(`Local hosted container operation failed: ${details} ${output}`);
  }
  return expectedFailure ? result.status : quiet ? result.stdout : result.status;
}
const context = JSON.parse(docker(["context", "inspect"], { quiet: true }));
assert.ok(context[0].Endpoints.docker.Host.startsWith("unix://"));
assert.ok(!environment.DOCKER_HOST || environment.DOCKER_HOST.startsWith("unix://"));
const portServer = http.createServer();
portServer.listen(0, "127.0.0.1");
await once(portServer, "listening");
const port = String(portServer.address().port);
await new Promise((done) => portServer.close(done));
const values = configuration("demo.posproduct.net", port);
values.RELEASE_TAG = project;
writeFileSync(
  file,
  Object.entries(values)
    .map(([k, v]) => `${k}=${v}\n`)
    .join(""),
  { mode: 0o600 },
);
const prefix = [
  "compose",
  "--project-directory",
  root,
  "--env-file",
  file,
  "-p",
  project,
  "-f",
  join(root, "compose.hosted.yml"),
];
const compose = (args, options) => docker([...prefix, ...args], options);
const maintenance = (action, ...extra) =>
  compose(["run", "--rm", "-T", "--no-deps", "tools", action, ...extra], { quiet: true });
let nginxStarted = false;
const nginxName = `${project}-https`;
let cookie = "";
const origin = "https://demo.posproduct.net";
function request(
  url,
  { method = "GET", data, token, type = "application/json", access = true } = {},
) {
  const body = data === undefined ? "" : type === "application/json" ? JSON.stringify(data) : data;
  return new Promise((done, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: url,
        method,
        headers: {
          Host: "demo.posproduct.net",
          "X-Forwarded-Proto": "https",
          "X-Forwarded-For": "192.0.2.10",
          Origin: origin,
          ...(access && cookie ? { Cookie: cookie } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { "Content-Type": type, "Content-Length": Buffer.byteLength(body) } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const bytes = Buffer.concat(chunks);
          const text = bytes.toString();
          let json;
          try {
            json = JSON.parse(text);
          } catch {}
          done({ status: res.statusCode, headers: res.headers, text, json, bytes });
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
const pass = (label) => console.log(`PASS: ${label}`);
try {
  compose(["config", "--quiet"]);
  compose(["--profile", "maintenance", "build", "demo-db", "api", "gateway", "tools"]);
  compose(["up", "-d", "--wait", "--wait-timeout", "90", "demo-db"]);
  compose([
    "exec",
    "-T",
    "demo-db",
    "sh",
    "-c",
    'PGPASSWORD="$DEMO_DB_PASSWORD" psql -h 127.0.0.1 -U pos_hosted_demo -d pos_platform_hosted_demo -Atc \"SELECT current_user\"',
  ]);
  maintenance("init");
  compose(["up", "-d", "--no-build", "--wait", "--wait-timeout", "90", "api", "gateway"]);
  assert.equal((await request("/api/v1/runtime", { access: false })).status, 401);
  const loginGate = await request("/_demo/access", {
    method: "POST",
    data: `password=${values.DEMO_ACCESS_PASSWORD}`,
    type: "application/x-www-form-urlencoded",
  });
  assert.equal(loginGate.status, 303);
  cookie = loginGate.headers["set-cookie"][0].split(";")[0];
  assert.equal((await request("/admin/orders")).status, 200);
  const runtime = (await request("/api/v1/runtime")).json.data;
  assert.equal(runtime.demoMode, true);
  assert.equal(runtime.deploymentId, "pos-platform-hosted-demo");
  assert.equal((await request("/api/v1/menu")).json.data.length, 15);
  assert.equal((await request("/uploads/menu/demo/milk-tea.svg")).status, 200);
  assert.equal((await request("/uploads/.demo-owner.json")).status, 404);
  pass("built images boot with fictional data; access gate covers frontend/API/uploads");
  const admin = runtime.accounts.find((account) => account.role === "ADMIN");
  const login = await request("/api/v1/auth/login", {
    method: "POST",
    data: { email: admin.email, password: admin.password },
  });
  assert.equal(login.status, 200);
  const token = login.json.data.token;
  assert.ok(token);
  assert.equal((await request("/api/v1/auth/me", { token })).status, 200);
  const table = (await request("/api/v1/tables", { token })).json.data.find(
    (row) => row.deliveryLink === false,
  );
  assert.ok(table, "Expected a dining table for the QR check");
  const qr = await request(`/api/v1/qr/table/${table.id}`);
  assert.equal(qr.status, 200);
  const expectedQr = await QRCode.toString(`${origin}/waiter?tableId=${table.id}`, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 2,
  });
  assert.ok(qr.text.includes(expectedQr.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "")));
  assert.ok(qr.text.includes("DEMO - TEMPORARY DATA"));
  assert.equal(
    (await request("/api/v1/qr/shop?baseUrl=https%3A%2F%2Fwrong.posproduct.net")).status,
    400,
  );
  const socket = io(`http://127.0.0.1:${port}/staff`, {
    transports: ["websocket"],
    reconnection: false,
    timeout: 5000,
    auth: { token },
    extraHeaders: {
      Host: "demo.posproduct.net",
      Origin: origin,
      Cookie: cookie,
      "X-Forwarded-Proto": "https",
    },
  });
  await new Promise((done, reject) => {
    socket.once("connect", done);
    socket.once("connect_error", reject);
  });
  socket.disconnect();
  pass(
    "POS bearer login, encoded HTTPS QR destination and authenticated Socket.IO work behind the gate",
  );
  const openOrders = (await request("/api/v1/orders?status=OPEN&paymentStatus=UNPAID", { token }))
    .json.data;
  for (const [index, method] of ["CASH", "PROMPTPAY"].entries()) {
    const order = openOrders[index];
    const paid = await request("/api/v1/payments/confirm", {
      method: "PATCH",
      token,
      data: {
        orderIds: [order.id],
        paymentMethod: method,
        expectedTotal: Number(order.grandTotal),
        ...(method === "CASH" ? { receivedAmount: Number(order.grandTotal) + 20 } : {}),
        paymentNote: "hosted trial",
      },
    });
    assert.equal(paid.status, 200);
    assert.ok(paid.json.data.paymentNote.startsWith("SIMULATED PAYMENT - NO MONEY MOVED"));
  }
  const menus = (await request("/api/v1/menu")).json.data;
  const bread = menus.find((item) => item.sku === "DEMO-KITCHEN-01");
  const created = await request("/api/v1/orders/manual", {
    method: "POST",
    token,
    data: {
      orderType: "TAKEAWAY",
      customerName: "Fictional Hosted Guest",
      items: [{ menuItemId: bread.id, quantity: 1 }],
    },
  });
  assert.equal(created.status, 201);
  pass("hosted order creation and cash/PromptPay confirmations retain simulation markers");
  const certificates = join(directory, "certificates");
  mkdirSync(certificates, { mode: 0o700 });
  const cert = spawnSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=demo.posproduct.net",
      "-keyout",
      join(certificates, "privkey.pem"),
      "-out",
      join(certificates, "fullchain.pem"),
    ],
    { stdio: "ignore" },
  );
  assert.equal(cert.status, 0);
  const nginxFile = join(directory, "demo-nginx.conf");
  // The sidecar shares the gateway namespace, so its loopback upstream is container port 8080.
  writeFileSync(nginxFile, nginxConfig({ ...values, DEMO_HTTP_PORT: "8080" }, true));
  const gatewayId = compose(["ps", "-q", "gateway"], { quiet: true }).trim();
  const mounts = [
    "--mount",
    `type=bind,src=${nginxFile},dst=/etc/nginx/conf.d/default.conf,readonly`,
    "--mount",
    `type=bind,src=${certificates},dst=/etc/letsencrypt/live/demo.posproduct.net,readonly`,
  ];
  docker(["run", "--rm", ...mounts, "nginx:stable-alpine", "nginx", "-t"]);
  docker(
    [
      "run",
      "-d",
      "--rm",
      "--name",
      nginxName,
      "--network",
      `container:${gatewayId}`,
      ...mounts,
      "nginx:stable-alpine",
    ],
    { quiet: true },
  );
  nginxStarted = true;
  const tlsScript = `const https=require('node:https');const request=(path,headers={})=>new Promise((resolve,reject)=>{const req=https.get({hostname:'127.0.0.1',port:443,path,rejectUnauthorized:false,headers:{Host:'demo.posproduct.net',...headers}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,text}));});req.on('error',reject);});(async()=>{for(let i=0;i<20;i++){try{const denied=await request('/api/v1/runtime');const runtime=await request('/api/v1/runtime',{Cookie:process.argv[1]});const me=await request('/api/v1/auth/me',{Cookie:process.argv[1],Authorization:'Bearer '+process.argv[2]});console.log(JSON.stringify({denied:denied.status,runtime:JSON.parse(runtime.text),me:me.status}));return;}catch{await new Promise(r=>setTimeout(r,250));}}process.exit(1);})();`;
  const tlsResult = JSON.parse(
    compose(["exec", "-T", "gateway", "node", "-e", tlsScript, cookie, token], { quiet: true }),
  );
  assert.equal(tlsResult.denied, 401);
  assert.equal(tlsResult.me, 200);
  assert.equal(tlsResult.runtime.data.generation, runtime.generation);
  docker(["rm", "-f", nginxName], { quiet: true });
  nginxStarted = false;
  pass(
    "generated Nginx configuration validates and proxies real local HTTPS with access cookie and POS JWT",
  );

  const apiId = compose(["ps", "-q", "api"], { quiet: true }).trim();
  const dbId = compose(["ps", "-q", "demo-db"], { quiet: true }).trim();
  for (const id of [apiId, dbId]) {
    const container = JSON.parse(docker(["inspect", id], { quiet: true }))[0];
    assert.equal(Object.keys(container.NetworkSettings.Networks).length, 1);
    assert.equal(Object.keys(container.HostConfig.PortBindings || {}).length, 0);
  }
  assert.equal(
    JSON.parse(docker(["network", "inspect", `${project}_private`], { quiet: true }))[0].Internal,
    true,
  );
  const roles = compose(
    [
      "exec",
      "-T",
      "demo-db",
      "psql",
      "-U",
      "pos_demo_owner",
      "-d",
      "pos_platform_hosted_demo",
      "-Atc",
      "SELECT rolsuper,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname='pos_hosted_demo'",
    ],
    { quiet: true },
  );
  assert.equal(roles.trim(), "f|f|f");
  pass(
    "API/database have no published ports or external network; app role lacks cluster privileges",
  );
  const activeReset = compose(
    ["run", "--rm", "-T", "--no-deps", "tools", "reset", "--confirm=pos_platform_hosted_demo"],
    { expectedFailure: true, quiet: true },
  );
  assert.notEqual(activeReset, 0, "Reset must refuse an active API");
  assert.equal((await request("/api/v1/runtime")).json.data.generation, runtime.generation);
  // Use a unique upload, since seeded files are identical before and after reset.
  const logo = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const form = new FormData();
  form.set("image", new Blob([logo], { type: "image/png" }), "test-logo.png");
  const multipart = new Response(form);
  const uploaded = await request("/api/v1/uploads/image", {
    method: "POST",
    token,
    type: multipart.headers.get("content-type"),
    data: Buffer.from(await multipart.arrayBuffer()),
  });
  assert.equal(uploaded.status, 200);
  const logoUrl = uploaded.json.data.url;
  assert.match(logoUrl, /^\/uploads\/images\/.+\.png$/);
  assert.deepEqual((await request(logoUrl)).bytes, logo);
  const edited = await request("/api/v1/settings/shop", {
    method: "PATCH",
    token,
    data: { name: "Edited hosted test cafe", logoUrl },
  });
  assert.equal(edited.status, 200);
  const ordering = "/api/v1/settings/ordering";
  const { settings, presets } = (await request(ordering, { token })).json.data;
  assert.equal(settings.tableOrdering, true);
  const saved = await request(ordering, {
    method: "PATCH",
    token,
    data: { ...settings, ...presets.counterService },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.data.tableOrdering, false);
  assert.equal(saved.json.data.automaticKitchen, false);
  assert.equal(saved.json.data.stockedProductDefault, true);
  assert.equal(saved.json.data.printReceiptByDefault, false);
  pass("uploaded a fictional logo and saved counter preferences on the clean install");
  compose(["stop", "gateway", "api"]);
  maintenance("init"); // Idempotent seed must preserve edits.
  const dump = join(directory, "database.dump"),
    archive = join(directory, "uploads.tar.gz");
  for (const [target, args] of [
    [
      dump,
      [
        "exec",
        "-T",
        "demo-db",
        "pg_dump",
        "-U",
        "pos_demo_owner",
        "-d",
        "pos_platform_hosted_demo",
        "-Fc",
      ],
    ],
    [
      archive,
      [
        "run",
        "--rm",
        "-T",
        "--no-deps",
        "--entrypoint",
        "node",
        "tools",
        "scripts/hosting/files.mjs",
        "backup",
      ],
    ],
  ]) {
    const fd = openSync(target, "wx", 0o600);
    try {
      compose(args, { output: fd });
    } finally {
      closeSync(fd);
    }
  }
  maintenance("reset", "--confirm=pos_platform_hosted_demo");
  compose(["up", "-d", "--no-build", "--wait", "--wait-timeout", "90", "api", "gateway"]);
  assert.notEqual((await request("/api/v1/runtime")).json.data.generation, runtime.generation);
  assert.equal((await request(logoUrl)).status, 404);
  assert.equal((await request("/api/v1/auth/me", { token })).status, 401);
  assert.equal((await request("/api/v1/settings/shop")).json.data.name, "Maple Demo Cafe");
  pass("guarded reset rotates generation, revokes old staff tokens and restores fixtures");
  compose(["stop", "gateway", "api"]);
  for (const [target, args] of [
    [
      dump,
      [
        "exec",
        "-T",
        "demo-db",
        "pg_restore",
        "--exit-on-error",
        "--clean",
        "--if-exists",
        "-U",
        "pos_demo_owner",
        "-d",
        "pos_platform_hosted_demo",
      ],
    ],
    [
      archive,
      [
        "run",
        "--rm",
        "-T",
        "--no-deps",
        "--entrypoint",
        "node",
        "tools",
        "scripts/hosting/files.mjs",
        "restore",
      ],
    ],
  ]) {
    const fd = openSync(target, "r");
    try {
      compose(args, { input: fd });
    } finally {
      closeSync(fd);
    }
  }
  compose(["up", "-d", "--no-build", "--wait", "--wait-timeout", "90", "api", "gateway"]);
  assert.equal((await request("/api/v1/runtime")).json.data.generation, runtime.generation);
  const restored = (await request("/api/v1/settings/shop")).json.data;
  assert.equal(restored.name, "Edited hosted test cafe");
  assert.equal(restored.logoUrl, logoUrl);
  assert.deepEqual((await request(logoUrl)).bytes, logo);
  const freshLogin = await request("/api/v1/auth/login", {
    method: "POST",
    data: { email: admin.email, password: admin.password },
  });
  assert.equal(freshLogin.status, 200);
  const restoredRules = await request(ordering, { token: freshLogin.json.data.token });
  assert.deepEqual(restoredRules.json.data.settings, saved.json.data);
  assert.deepEqual(restoredRules.json.data.previousSettings, settings);
  pass("restored database, exact uploaded logo bytes and saved ordering preferences together");
} catch (error) {
  compose(["logs", "--tail", "30", "api", "gateway", "demo-db"]);
  throw error;
} finally {
  if (nginxStarted) docker(["rm", "-f", nginxName], { quiet: true });
  compose(["down", "--volumes", "--remove-orphans"]); // Only this randomly named disposable test project.
  rmSync(directory, { recursive: true, force: true });
}
