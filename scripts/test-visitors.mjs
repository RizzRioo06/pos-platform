// Real local databases/processes; browser and hardware walkthroughs remain manual.
import assert from "node:assert/strict";
import { readFile, writeFile, readdir, access } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { request as rawRequest } from "node:http";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { configuration, HOME, ROOT, OWNER, resource, requireBackend } from "./visitors/config.mjs";
import { VisitorManager } from "./visitors/manager.mjs";
const { Client } = requireBackend("pg");
const { io } = createRequire(join(ROOT, "frontend_pos/package.json"))("socket.io-client");
const config = await configuration();
assert.equal(
  (await readdir(join(HOME, "records"))).length,
  0,
  "Stop/expire visitor workspaces before this disposable integration check.",
);
const db = new Client({ connectionString: config.databaseUrl });
await db.connect();
const workspaceDatabases = async () =>
  (await db.query("SELECT datname FROM pg_database WHERE datname LIKE 'pos\\_ws\\_%' ESCAPE '\\'"))
    .rows;
assert.equal(
  (await workspaceDatabases()).length,
  0,
  "Existing workspace databases require operator review; tests will not replace them.",
);
let manager,
  managerProcess,
  stage = "startup",
  total = 0;
const pass = (label) => {
  total++;
  console.log(`PASS: ${label}`);
};
async function http(
  base,
  path,
  { cookie, token, method = "GET", body, origin, headers = {} } = {},
) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(origin ? { Origin: origin } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(120000),
  });
  const raw = await response.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    data = raw;
  }
  return { status: response.status, data, headers: response.headers };
}
async function claim(created) {
  const url = new URL(created.url),
    secret = new URLSearchParams(url.hash.slice(1)).get("access");
  const response = await http(url.origin, "/__workspace/claim", {
    method: "POST",
    origin: url.origin,
    body: { secret },
  });
  assert.equal(response.status, 200);
  return {
    id: created.id,
    base: url.origin,
    cookie: response.headers.get("set-cookie").split(";")[0],
    secret,
  };
}
const request = (w, path, options) => http(w.base, path, { cookie: w.cookie, ...options });
async function login(w) {
  const runtime = await request(w, "/api/v1/runtime");
  assert.equal(runtime.data.data.workspace.id, w.id);
  assert.deepEqual(Object.keys(runtime.data.data.workspace).sort(), [
    "hardExpiresAt",
    "id",
    "idleExpiresAt",
  ]);
  const account = runtime.data.data.accounts.find((row) => row.role === "ADMIN");
  const response = await request(w, "/api/v1/auth/login", { method: "POST", body: account });
  assert.equal(response.status, 200);
  return response.data.data.token;
}
async function socket(w, token, allowed = true, path = "/staff") {
  const client = io(w.base + path, {
    forceNew: true,
    reconnection: false,
    timeout: 3000,
    transports: ["websocket"],
    extraHeaders: { Cookie: w.cookie, Origin: w.base },
    auth: { token },
  });
  await new Promise((done, reject) => {
    client.once("connect", () =>
      allowed ? done() : reject(new Error("Unexpected socket access")),
    );
    client.once("connect_error", () =>
      allowed ? reject(new Error("Socket access failed")) : done(),
    );
  });
  if (!allowed) client.disconnect();
  return client;
}
const gone = async (id) => {
  assert.equal(
    (await db.query("SELECT count(*) FROM pg_database WHERE datname=$1", [resource(id).database]))
      .rows[0].count,
    "0",
  );
  assert.equal(
    (await db.query("SELECT count(*) FROM pg_roles WHERE rolname=$1", [resource(id).role])).rows[0]
      .count,
    "0",
  );
  await assert.rejects(access(resource(id).directory));
  await assert.rejects(access(join(HOME, "records", `${id}.json`)));
};
try {
  manager = new VisitorManager(config);
  await manager.start();
  assert.equal(
    (
      await http("http://127.0.0.1:5180", "/workspaces", {
        method: "POST",
        origin: "http://other.example.test",
        body: {},
      })
    ).status,
    403,
  );
  stage = "simultaneous allocation";
  const [first, second] = await Promise.all([manager.create(), manager.create()]);
  const a = await claim(first),
    b = await claim(second);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.base, b.base);
  await assert.rejects(manager.create(), (error) => error.status === 429);
  pass("two simultaneous visitors receive separate origins and admission refuses excess capacity");

  stage = "private gateway";
  assert.equal((await http(a.base, "/api/v1/menu")).status, 403);
  const foreignHost = await new Promise((done, reject) => {
    const req = rawRequest(a.base, { headers: { Host: "foreign.example.test" } }, (res) => {
      res.resume();
      done(res.statusCode);
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal(foreignHost, 403);
  assert.equal((await http(a.base, "/api/v1/menu", { cookie: b.cookie })).status, 403);
  assert.equal((await request(a, "/api/v1/menu", { origin: b.base })).status, 403);
  assert.equal(
    (
      await request(a, "/__workspace/reset", {
        method: "POST",
        origin: b.base,
        body: { confirm: "reset" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await http(a.base, "/__workspace/claim", {
        method: "POST",
        origin: a.base,
        body: { secret: a.secret },
      })
    ).status,
    403,
  );
  const ar = manager.records.get(a.id),
    br = manager.records.get(b.id);
  const direct = `http://127.0.0.1:${4200 + ar.slot}`;
  assert.equal((await http(direct, "/api/v1/menu")).status, 410);
  assert.equal(
    (
      await http(direct, "/api/v1/menu", {
        headers: { "x-pos-workspace-gateway": br.gatewaySecret },
      })
    ).status,
    410,
  );
  pass(
    "one-use entry links, private cookies, host/origin checks and backend gateway secrets prevent bypass",
  );

  stage = "database and role isolation";
  const cross = new URL(manager.environment(ar).DATABASE_URL);
  cross.pathname = `/${resource(b.id).database}`;
  const forbidden = new Client({ connectionString: cross.href, connectionTimeoutMillis: 2000 });
  await assert.rejects(forbidden.connect(), (error) => error.code === "42501");
  await forbidden.end();
  a.token = await login(a);
  b.token = await login(b);
  assert.equal((await request(b, "/api/v1/auth/me", { token: a.token })).status, 401);
  await socket(b, a.token, false);
  const staffA = await socket(a, a.token),
    staffB = await socket(b, b.token);
  let bSawA = false;
  staffB.on("order-created", () => {
    bSawA = true;
  });
  assert.equal(
    (
      await request(a, "/api/v1/settings/shop", {
        method: "PATCH",
        token: a.token,
        body: { name: "Visitor A Cafe" },
      })
    ).status,
    200,
  );
  assert.notEqual((await request(b, "/api/v1/settings/shop")).data.data.name, "Visitor A Cafe");
  const menu = (await request(a, "/api/v1/menu")).data.data;
  const item = menu.find((row) => row.sku === "DEMO-KITCHEN-01");
  const tables = (await request(a, "/api/v1/tables", { token: a.token })).data.data;
  const ordered = await request(a, "/api/v1/orders", {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() },
    body: {
      orderType: "DINE_IN",
      tableId: tables[0].id,
      items: [{ menuItemId: item.id, quantity: 1 }],
    },
  });
  assert.equal(ordered.status, 201);
  await delay(200);
  assert.equal(bSawA, false);
  assert.notEqual(
    (await request(b, `/api/v1/orders/${ordered.data.data.id}`, { token: b.token })).status,
    200,
  );
  pass("database roles, settings, orders, JWTs and live socket events remain isolated");

  stage = "uploads and printing";
  const canary = join(resource(a.id).directory, "uploads/visitor-note.txt");
  await writeFile(canary, "fictional visitor A upload");
  assert.equal((await request(a, "/uploads/visitor-note.txt")).status, 200);
  assert.equal((await request(b, "/uploads/visitor-note.txt")).status, 404);
  const print = await request(a, "/api/v1/print-jobs", {
    method: "POST",
    token: a.token,
    body: { orderId: ordered.data.data.id, printType: "RECEIPT", payload: { demoMode: false } },
  });
  assert.equal(print.status, 201);
  assert.equal(print.data.data.payload.demoMode, true);
  const aJobs = await request(a, "/api/v1/print-jobs", { token: a.token });
  const bJobs = await request(b, "/api/v1/print-jobs", { token: b.token });
  assert.equal(aJobs.status, 200);
  assert.equal(bJobs.status, 200);
  assert.ok(aJobs.data.data.some((job) => job.id === print.data.data.id));
  assert.deepEqual(bJobs.data.data, []);
  const page = await request(a, "/login");
  assert.equal(page.status, 200);
  assert.match(page.data, /pos-visitor-deployment/);
  assert.equal(page.headers.get("cache-control"), "no-store");
  const icon = await request(a, "/showcase/icons/line.svg");
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get("content-type"), "image/svg+xml");
  const font = await request(a, "/fonts/NotoSansMyanmar-Regular.ttf");
  assert.equal(font.status, 200);
  assert.equal(font.headers.get("content-type"), "font/ttf");
  assert.ok(!page.data.includes(ar.databasePassword) && !page.data.includes(ar.gatewaySecret));
  pass(
    "uploads and print jobs stay private; authenticated HTML contains only public deployment configuration",
  );

  stage = "owner reset";
  const oldCookie = a.cookie,
    oldToken = a.token;
  const bGeneration = (await request(b, "/api/v1/runtime")).data.data.generation;
  assert.equal(
    (await request(a, "/__workspace/reset", { method: "POST", origin: a.base, body: {} })).status,
    400,
  );
  const reset = await request(a, "/__workspace/reset", {
    method: "POST",
    origin: a.base,
    body: { confirm: "reset" },
  });
  assert.equal(reset.status, 200);
  a.cookie = reset.headers.get("set-cookie").split(";")[0];
  assert.equal(staffA.connected, false);
  assert.equal((await http(a.base, "/api/v1/menu", { cookie: oldCookie })).status, 403);
  assert.equal((await request(a, "/api/v1/auth/me", { token: oldToken })).status, 401);
  assert.equal((await request(a, "/uploads/visitor-note.txt")).status, 404);
  assert.equal((await request(b, "/api/v1/runtime")).data.data.generation, bGeneration);
  assert.equal(staffB.connected, true);
  assert.equal(
    (
      await request(a, "/__workspace/reset", {
        method: "POST",
        origin: a.base,
        body: { confirm: "reset" },
      })
    ).status,
    429,
  );
  staffA.disconnect();
  staffB.disconnect();
  pass("owner reset rotates sessions/JWTs, disconnects sockets and restores only that workspace");

  stage = "idle expiry and cleanup";
  ar.idleExpiresAt = Date.now() - 1;
  await manager.save(ar);
  await manager.writeLease(ar);
  assert.equal((await request(a, "/api/v1/menu")).status, 410);
  assert.equal(
    (
      await http(direct, "/api/v1/print-jobs", {
        token: oldToken,
        headers: { "x-pos-workspace-gateway": ar.gatewaySecret },
      })
    ).status,
    410,
  );
  await manager.sweep();
  await gone(a.id);
  assert.equal((await request(b, "/api/v1/runtime")).status, 200);
  pass("idle expiry denies HTTP/print access immediately and removes only owned resources");

  stage = "ownership mismatch and retry";
  const markerFile = join(resource(b.id).directory, ".owner.json");
  const marker = await readFile(markerFile, "utf8");
  const leaseBeforeRefusal = await readFile(join(resource(b.id).directory, "lease.json"), "utf8");
  await writeFile(markerFile, JSON.stringify({ owner: OWNER, id: b.id, nonce: "unowned" }));
  assert.equal(await manager.serial(() => manager.cleanup(br)), false);
  assert.equal(
    (await db.query("SELECT count(*) FROM pg_database WHERE datname=$1", [resource(b.id).database]))
      .rows[0].count,
    "1",
  );
  assert.equal(br.status, "cleanup_failed");
  assert.equal(
    await readFile(join(resource(b.id).directory, "lease.json"), "utf8"),
    leaseBeforeRefusal,
  );
  await writeFile(markerFile, marker);
  const role = resource(b.id).role;
  const roleMarker = (
    await db.query(
      "SELECT shobj_description(oid,'pg_authid') AS marker FROM pg_roles WHERE rolname=$1",
      [role],
    )
  ).rows[0].marker;
  await db.query(`COMMENT ON ROLE ${role} IS 'unowned'`);
  assert.equal(await manager.serial(() => manager.cleanup(br)), false);
  await access(resource(b.id).directory);
  await db.query(`COMMENT ON ROLE ${role} IS '${roleMarker}'`);
  assert.equal(await manager.serial(() => manager.cleanup(br)), true);
  await gone(b.id);
  pass(
    "cleanup refuses mismatched ownership, retains its journal and succeeds after reviewed recovery",
  );

  stage = "failed provisioning rollback";
  const command = manager.command;
  manager.command = async () => {
    throw new Error("Forced local fixture failure");
  };
  try {
    await assert.rejects(manager.create(), (error) => error.status === 503);
  } finally {
    manager.command = command;
  }
  assert.equal(manager.records.size, 0);
  assert.equal((await workspaceDatabases()).length, 0);
  pass("failed provisioning removes its owned partial database, role, files and journal");

  stage = "hard expiry clamp";
  const c = await claim(await manager.create()),
    cr = manager.records.get(c.id);
  cr.hardExpiresAt = Date.now() + 5000;
  await manager.activity(cr, c.secret);
  assert.equal(cr.idleExpiresAt, cr.hardExpiresAt);
  cr.hardExpiresAt = Date.now() - 1;
  await manager.save(cr);
  await manager.writeLease(cr);
  await assert.rejects(manager.activity(cr, c.secret), (error) => error.status === 410);
  await manager.sweep();
  await gone(c.id);
  pass("activity never extends hard expiry and cannot revive an expired workspace");

  stage = "storage quota";
  const d = await claim(await manager.create()),
    dr = manager.records.get(d.id);
  await writeFile(
    join(resource(d.id).directory, "uploads/quota.bin"),
    Buffer.alloc(21 * 1024 * 1024),
  );
  dr.usageCheckedAt = 0;
  await manager.sweep();
  await gone(d.id);
  pass("workspace storage limits expire and clean oversized uploads");

  stage = "visitor end action";
  const e = await claim(await manager.create());
  assert.equal(
    (
      await request(e, "/__workspace/end", {
        method: "POST",
        origin: e.base,
        body: { confirm: "end" },
      })
    ).status,
    202,
  );
  for (let i = 0; manager.records.has(e.id); i++) {
    assert.ok(i < 100);
    await delay(100);
  }
  await gone(e.id);
  pass("ending a visitor workspace frees its database, files and capacity");

  await manager.close();
  manager = null;
  stage = "manager crash and restart";
  managerProcess = spawn(process.execPath, ["scripts/visitor-command.mjs", "start"], {
    cwd: ROOT,
    stdio: "ignore",
  });
  for (let i = 0; ; i++) {
    try {
      if ((await http("http://127.0.0.1:5180", "/")).status === 200) break;
    } catch {
      /* Starting. */
    }
    assert.ok(i < 100);
    await delay(100);
  }
  const creation = await http("http://127.0.0.1:5180", "/workspaces", {
    method: "POST",
    origin: "http://127.0.0.1:5180",
    body: {},
  });
  assert.equal(creation.status, 201);
  const orphan = await claim(creation.data);
  const saved = JSON.parse(await readFile(join(HOME, "records", `${orphan.id}.json`), "utf8"));
  await new Promise((done) => {
    managerProcess.once("exit", done);
    managerProcess.kill("SIGKILL");
  });
  managerProcess = null;
  await delay(13500);
  try {
    const response = await http(`http://127.0.0.1:${4200 + saved.slot}`, "/api/v1/menu", {
      headers: { "x-pos-workspace-gateway": saved.gatewaySecret },
    });
    assert.equal(response.status, 410);
  } catch (error) {
    if (error.code === "ERR_ASSERTION") throw error;
  }
  manager = new VisitorManager(config);
  await manager.start();
  await gone(orphan.id);
  assert.equal(manager.records.size, 0);
  pass("manager loss expires orphan APIs; restart recovers and cleans journaled resources");
  console.log(`PASS: ${total} local visitor lifecycle scenarios. No visitor workspaces remain.`);
} catch (error) {
  await writeFile(
    join(HOME, "integration-error.txt"),
    `${error.stack || String(error)}\n${error.cause?.stack || ""}\n${error.cause?.cause?.stack || ""}`,
    { mode: 0o600 },
  );
  console.error(
    `FAIL: visitor integration during ${stage} (${error.code || error.name}); diagnostics kept privately.`,
  );
  process.exitCode = 1;
} finally {
  if (managerProcess)
    await new Promise((done) => {
      managerProcess.once("exit", done);
      managerProcess.kill("SIGTERM");
    });
  if (manager) await manager.close();
  await db.end();
}
