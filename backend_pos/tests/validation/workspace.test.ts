import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { readDeployment } from "../../src/config/deployment";
import { env } from "../../src/config/env";
import {
  readWorkspaceLease,
  workspaceActive,
  workspaceGatewayAllowed,
} from "../../src/demo/workspaceLease";

const id = "a".repeat(32),
  secret = "b".repeat(64);
const config = {
  NODE_ENV: "development",
  DEMO_MODE: "true",
  DEMO_WORKSPACE_ID: id,
  DEMO_GATEWAY_SECRET: secret,
  DEMO_LEASE_FILE: `../.local/visitor-demo/workspaces/${id}/lease.json`,
  DEPLOYMENT_ID: `visitor-${id}`,
  HOST: "127.0.0.1",
  PORT: "4200",
  DATABASE_URL: `postgresql://pos_ws_${id}:unit-only@127.0.0.1:55435/pos_ws_${id}`,
  JWT_SECRET: "c".repeat(64),
  UPLOAD_DIR: `../.local/visitor-demo/workspaces/${id}/uploads`,
  PUBLIC_BASE_URL: "http://127.0.0.1:5200",
  QR_BASE_URL: "http://127.0.0.1:5200",
  CORS_ORIGIN: "http://127.0.0.1:5200",
  REDIS_URL: "",
};
test("visitor configuration binds exact role/database/identity/ports and owned filesystem paths", () => {
  assert.equal(readDeployment(config).DEMO_WORKSPACE_ID, id);
  for (const patch of [
    { DEMO_MODE: "false" },
    { DEMO_WORKSPACE_ID: "../../escape" },
    { PORT: "4204" },
    { DATABASE_URL: config.DATABASE_URL.replace("55435", "55434") },
    { DATABASE_URL: config.DATABASE_URL.replace(`/pos_ws_${id}`, "/pos_local") },
    { DATABASE_URL: config.DATABASE_URL.replace(`pos_ws_${id}:`, "pos_allocator:") },
    { DEPLOYMENT_ID: "pos-platform-demo" },
    { UPLOAD_DIR: "../.local/demo-uploads" },
    { DEMO_LEASE_FILE: "../.local/unowned.json" },
    { DEMO_GATEWAY_SECRET: "" },
    {
      PUBLIC_BASE_URL: "http://127.0.0.1:5201",
      QR_BASE_URL: "http://127.0.0.1:5201",
      CORS_ORIGIN: "http://127.0.0.1:5201",
    },
  ])
    assert.throws(() => readDeployment({ ...config, ...patch }));
});
test("workspace lease fails closed for expiry, reset, dead manager and incorrect gateway secrets", () => {
  const saved = {
    DEMO_WORKSPACE_ID: env.DEMO_WORKSPACE_ID,
    DEMO_GATEWAY_SECRET: env.DEMO_GATEWAY_SECRET,
    DEMO_LEASE_FILE: env.DEMO_LEASE_FILE,
  };
  const directory = mkdtempSync(path.join(tmpdir(), "pos-visitor-lease-"));
  const file = path.join(directory, "lease.json"),
    now = Date.now();
  const lease = {
    owner: "pos-visitor-workspaces-v1",
    id,
    status: "active",
    gatewayHash: createHash("sha256").update(secret).digest("hex"),
    idleExpiresAt: now + 60000,
    hardExpiresAt: now + 120000,
    managerUntil: now + 12000,
  };
  const write = (patch: object) => writeFileSync(file, JSON.stringify({ ...lease, ...patch }));
  try {
    Object.assign(env, {
      DEMO_WORKSPACE_ID: id,
      DEMO_GATEWAY_SECRET: secret,
      DEMO_LEASE_FILE: file,
    });
    write({});
    assert.equal(workspaceActive(), true);
    assert.deepEqual(Object.keys(readWorkspaceLease()!).sort(), [
      "hardExpiresAt",
      "id",
      "idleExpiresAt",
    ]);
    assert.equal(workspaceGatewayAllowed(secret), true);
    assert.equal(workspaceGatewayAllowed("wrong"), false);
    assert.equal(workspaceGatewayAllowed(undefined), false);
    for (const patch of [
      { idleExpiresAt: now - 1 },
      { hardExpiresAt: now - 1 },
      { managerUntil: now - 1 },
      { id: "other" },
      { status: "resetting" },
      { gatewayHash: "old-launch" },
      { owner: "unowned" },
      { idleExpiresAt: "tomorrow" },
    ]) {
      write(patch);
      assert.equal(workspaceGatewayAllowed(secret), false);
    }
    writeFileSync(file, "invalid json");
    assert.equal(workspaceActive(), false);
    rmSync(file);
    assert.equal(workspaceActive(), false);
    env.DEMO_WORKSPACE_ID = "";
    assert.equal(workspaceGatewayAllowed(undefined), true);
  } finally {
    Object.assign(env, saved);
    rmSync(directory, { recursive: true, force: true });
  }
});
