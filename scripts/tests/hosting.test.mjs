import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import { once } from "node:events";
import { mkdtemp, writeFile, readFile, mkdir, rm, copyFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { configuration, validate, nginxConfig, hostname, root } from "../hosting.mjs";
import { createGateway } from "../../frontend_pos/scripts/hosted-gateway.mjs";
const require = createRequire(resolve(root, "frontend_pos/package.json"));
const { WebSocket, WebSocketServer } = require("ws");
const origin = "https://demo.posproduct.net";
const password = "a".repeat(48),
  secret = "b".repeat(64);
const headers = {
  Host: "demo.posproduct.net",
  "X-Forwarded-Proto": "https",
  "X-Forwarded-For": "192.0.2.1",
  Origin: origin,
};
const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
};
const close = async (server) => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
};
function request(base, url, { method = "GET", cookie, data, extra = {} } = {}) {
  return new Promise((done, reject) => {
    const req = http.request(
      base + url,
      {
        method,
        headers: {
          ...headers,
          ...(cookie ? { Cookie: cookie } : {}),
          ...(data
            ? {
                "Content-Type": "application/x-www-form-urlencoded",
                "Content-Length": Buffer.byteLength(data),
              }
            : {}),
          ...extra,
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => done({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end(data);
  });
}
async function fixture(action) {
  const webRoot = await mkdtemp(join(tmpdir(), "pos-hosted-web-"));
  await writeFile(join(webRoot, "index.html"), "<h1>Demo application</h1>");
  await writeFile(join(webRoot, "main.js"), 'console.log("demo")');
  await writeFile(join(webRoot, "main.js.map"), "private-map");
  const upstream = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      res.setHeader("Cache-Control", "public");
      res.setHeader("Set-Cookie", "bad=upstream");
      res.end(JSON.stringify({ url: req.url, headers: req.headers, body }));
    });
  });
  const upstreamUrl = await listen(upstream);
  let time = Date.now();
  const gateway = createGateway({
    origin,
    password,
    secret,
    upstream: upstreamUrl,
    webRoot,
    now: () => time,
  });
  const base = await listen(gateway);
  const access = async () => {
    const response = await request(base, "/_demo/access", {
      method: "POST",
      data: `password=${password}`,
    });
    assert.equal(response.status, 303);
    return response.headers["set-cookie"][0].split(";")[0];
  };
  try {
    await action({ base, upstream, access, setTime: (value) => (time = value), time });
  } finally {
    await close(gateway);
    await close(upstream);
    await rm(webRoot, { recursive: true, force: true });
  }
}

test("configuration generates separate real secrets, refuses placeholders and renders complete hostname-specific ingress", () => {
  const values = configuration("demo.posproduct.net");
  assert.equal(validate(values), values);
  assert.notEqual(values.DEMO_DB_PASSWORD, configuration("demo.posproduct.net").DEMO_DB_PASSWORD);
  for (const host of [
    "example.com",
    "demo.example.com",
    "demo.test",
    "demo.localhost",
    "https://demo.posproduct.net",
    "demo.posproduct.net;bad",
    "DEMO.posproduct.net",
    "127.0.0.1",
  ])
    assert.throws(() => hostname(host));
  assert.throws(() => validate({ ...values, DEMO_DB_PASSWORD: "production-secret" }));
  assert.throws(() => validate({ ...values, DEMO_COOKIE_SECRET: values.DEMO_JWT_SECRET }));
  const nginx = nginxConfig(values, true);
  assert.match(nginx, /server_name demo\.posproduct\.net;/);
  assert.match(nginx, /127\.0\.0\.1:5188/);
  assert.match(nginx, /letsencrypt\/live\/demo\.posproduct\.net/);
  assert.match(nginx, /X-Forwarded-For \$remote_addr/);
  assert.doesNotMatch(nginx, /<generated|example\.com/);
});
test("access gate protects pages, APIs, uploads and bearer tokens; uses expiring secure host-only cookies", () =>
  fixture(async ({ base, access, setTime, time }) => {
    assert.equal((await request(base, "/admin")).status, 303);
    assert.equal((await request(base, "/api/v1/runtime")).status, 401);
    assert.equal((await request(base, "/uploads/menu/demo/photo.jpg")).status, 401);
    assert.equal(
      (await request(base, "/_demo/access", { extra: { Host: "wrong.posproduct.net" } })).status,
      421,
    );
    assert.equal(
      (await request(base, "/_demo/access", { extra: { "X-Forwarded-Proto": "http" } })).status,
      421,
    );
    assert.equal(
      (
        await request(base, "/_demo/access", {
          method: "POST",
          data: `password=${password}`,
          extra: { Origin: "https://attacker.test" },
        })
      ).status,
      403,
    );
    assert.equal(
      (await request(base, "/_demo/access", { method: "POST", data: "password=wrong" })).status,
      401,
    );
    assert.equal(
      (await request(base, "/_demo/access", { method: "POST", data: "action=enter" })).status,
      401,
    );
    const login = await request(base, "/_demo/access", {
      method: "POST",
      data: `password=${password}`,
    });
    assert.match(
      login.headers["set-cookie"][0],
      /__Host-pos_demo_access=.*Secure; HttpOnly; SameSite=Strict/,
    );
    assert.doesNotMatch(login.headers["set-cookie"][0], /Domain=/);
    const cookie = await access();
    const result = await request(base, "/api/v1/orders", {
      method: "POST",
      cookie,
      data: "order=fictional",
      extra: { Authorization: "Bearer sample-jwt", "X-Pos-Workspace-Gateway": "forged" },
    });
    assert.equal(result.status, 200);
    const received = JSON.parse(result.body);
    assert.equal(received.headers.authorization, "Bearer sample-jwt");
    assert.equal(received.headers.cookie, undefined);
    assert.equal(received.headers["x-pos-workspace-gateway"], undefined);
    assert.equal(result.headers["cache-control"], "no-store");
    assert.equal(result.headers["set-cookie"], undefined);
    assert.equal(
      (
        await request(base, "/api/v1/orders", {
          method: "POST",
          cookie,
          data: "x=1",
          extra: { Origin: "https://attacker.test" },
        })
      ).status,
      403,
    );
    assert.equal((await request(base, "/admin/orders", { cookie })).status, 200);
    assert.equal((await request(base, "/missing.js", { cookie })).status, 404);
    assert.equal((await request(base, "/main.js.map", { cookie })).status, 404);
    assert.equal((await request(base, "/uploads/.demo-owner.json", { cookie })).status, 404);
    assert.equal(
      (await request(base, "/api/v1/runtime", { cookie: cookie + "tamper" })).status,
      401,
    );
    setTime(time + 43200001);
    assert.equal((await request(base, "/api/v1/runtime", { cookie })).status, 401);
  }));
test("login rate limits reject brute force without exposing any app endpoint", () =>
  fixture(async ({ base }) => {
    for (let i = 0; i < 10; i++)
      assert.equal(
        (await request(base, "/_demo/access", { method: "POST", data: "password=wrong" })).status,
        401,
      );
    assert.equal(
      (await request(base, "/_demo/access", { method: "POST", data: `password=${password}` }))
        .status,
      429,
    );
  }));
test("Socket.IO upgrades require the gate cookie and origin and preserve the POS protocol", () =>
  fixture(async ({ base, upstream, access }) => {
    const wss = new WebSocketServer({ server: upstream });
    wss.on("connection", (peer) => peer.on("message", (value) => peer.send(value)));
    const connect = (cookie) =>
      new WebSocket(base.replace("http:", "ws:") + "/socket.io/?EIO=4&transport=websocket", {
        headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) },
      });
    const rejected = connect();
    const code = await new Promise((done) => {
      rejected.on("unexpected-response", (_req, res) => {
        res.resume();
        rejected.terminate();
        done(res.statusCode);
      });
      rejected.on("error", () => {});
    });
    assert.equal(code, 401);
    const socket = connect(await access());
    await once(socket, "open");
    socket.send("demo-live-update");
    const [message] = await once(socket, "message");
    assert.equal(message.toString(), "demo-live-update");
    socket.terminate();
    await once(socket, "close");
    wss.close();
  }));
test("operator commands reject wrong reset targets and back up the deployed release before update", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "pos-hosting-operator-"));
  try {
    await mkdir(join(sandbox, "scripts"), { recursive: true });
    await mkdir(join(sandbox, "backend_pos"));
    await writeFile(join(sandbox, "backend_pos/package.json"), "{}");
    await symlink(
      resolve(root, "backend_pos/node_modules"),
      join(sandbox, "backend_pos/node_modules"),
    );
    await copyFile(resolve(root, "scripts/hosting.mjs"), join(sandbox, "scripts/hosting.mjs"));
    await mkdir(join(sandbox, ".local/hosting"), { recursive: true });
    await mkdir(join(sandbox, "bin"));
    const log = join(sandbox, "calls.jsonl");
    await writeFile(
      join(sandbox, "bin/docker"),
      `#!${process.execPath}\nimport fs from 'node:fs';\nconst a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(a)+'\\n');\nif(a[0]==='context') console.log(JSON.stringify([{Endpoints:{docker:{Host:'unix:///tmp/fake-only.sock'}}}]));\nif(a.includes('pg_dump')) process.stdout.write('fake-dump');\nif(a.includes('scripts/hosting/files.mjs')) process.stdout.write('fake-archive');\n`,
      { mode: 0o755 },
    );
    const values = configuration("demo.posproduct.net");
    const envFile = join(sandbox, ".local/hosting/compose.env");
    const serialize = (v) =>
      Object.entries(v)
        .map(([k, value]) => `${k}=${value}\n`)
        .join("");
    await writeFile(envFile, serialize({ ...values, RELEASE_TAG: "new-release" }), { mode: 0o600 });
    await writeFile(
      join(sandbox, ".local/hosting/deployed.env"),
      serialize({ ...values, RELEASE_TAG: "old-release" }),
      { mode: 0o600 },
    );
    const run = (args) =>
      spawnSync(process.execPath, [join(sandbox, "scripts/hosting.mjs"), ...args], {
        cwd: sandbox,
        env: {
          ...process.env,
          PATH: `${join(sandbox, "bin")}:${process.env.PATH}`,
          DOCKER_HOST: "",
          DOCKER_CONTEXT: "",
        },
        encoding: "utf8",
      });
    assert.equal(run(["reset", "--confirm=production"]).status, 1);
    assert.equal(await readFile(log, "utf8").catch(() => ""), "");
    for (const args of [["backup"], ["up"], ["reset", "--confirm=pos_platform_hosted_demo"]])
      assert.equal(
        run(args).status,
        1,
        "Pending builds must not be deployed through backup/reset/up",
      );
    const update = run(["update"]);
    assert.equal(update.status, 0, update.stderr);
    const calls = (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const stop = calls.findIndex((args) => args.includes("stop"));
    const dump = calls.findIndex((args) => args.includes("pg_dump"));
    const init = calls.findIndex((args) => args.at(-1) === "init");
    assert.ok(stop >= 0 && dump > stop && init > dump);
    const { readdir } = await import("node:fs/promises");
    const backups = await readdir(join(sandbox, ".local/hosting/backups"));
    const manifest = JSON.parse(
      await readFile(join(sandbox, ".local/hosting/backups", backups[0], "manifest.json")),
    );
    assert.equal(manifest.release, "old-release");
    assert.match(
      await readFile(join(sandbox, ".local/hosting/deployed.env"), "utf8"),
      /RELEASE_TAG=new-release/,
    );
    assert.equal(
      run(["restore", "--backup=../../other", "--confirm=pos_platform_hosted_demo"]).status,
      1,
    );
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});
