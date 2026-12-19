import assert from "node:assert/strict";
import test from "node:test";
import { readDeployment } from "../../src/config/deployment";
const config = {
  NODE_ENV: "production",
  DEMO_MODE: "true",
  DEMO_HOSTED: "true",
  DEMO_RENDER: "true",
  DEPLOYMENT_ID: "pos-platform-render-demo",
  HOST: "127.0.0.1",
  PORT: "4000",
  DATABASE_URL: `postgresql://pos_render_demo:${"a".repeat(64)}@dpg-demotest-a:5432/pos_platform_render_demo`,
  JWT_SECRET: "b".repeat(64),
  PUBLIC_BASE_URL: "https://pos-demo-abc.onrender.com",
  QR_BASE_URL: "https://pos-demo-abc.onrender.com",
  CORS_ORIGIN: "https://pos-demo-abc.onrender.com",
  UPLOAD_DIR: "/app/demo/uploads",
  REDIS_URL: "",
  RENDER: "true",
  RENDER_SERVICE_ID: "srv-test123",
  RENDER_EXTERNAL_URL: "https://pos-demo-abc.onrender.com",
};
test("Render demo retains dedicated database, platform, loopback API and same-origin boundaries", () => {
  assert.equal(readDeployment(config).DEMO_RENDER, true);
  for (const changes of [
    { DEMO_MODE: "false" },
    { DEMO_HOSTED: "false" },
    { DEMO_RENDER: "false" },
    { DEMO_RENDER: "yes" },
    { RENDER: "" },
    { RENDER_SERVICE_ID: "existing-client" },
    { RENDER_EXTERNAL_URL: "https://other.onrender.com" },
    { NODE_ENV: "development" },
    { DEPLOYMENT_ID: "normal-shop" },
    { HOST: "0.0.0.0" },
    { PORT: "10000" },
    { DATABASE_URL: config.DATABASE_URL.replace("pos_platform_render_demo", "pos_local") },
    { DATABASE_URL: config.DATABASE_URL.replace("dpg-demotest-a", "127.0.0.1") },
    { DATABASE_URL: config.DATABASE_URL.replace("pos_render_demo:", "pos_render_owner:") },
    { DATABASE_URL: config.DATABASE_URL + "?schema=other" },
    { UPLOAD_DIR: "/app/uploads" },
    { QR_BASE_URL: "https://other.onrender.com" },
    { CORS_ORIGIN: "*" },
    { DEMO_WORKSPACE_ID: "a".repeat(32) },
    { DEMO_LAN_HOST: "192.168.1.2" },
  ])
    assert.throws(
      () => readDeployment({ ...config, ...changes }),
      /Refusing demo|Invalid configuration/,
    );
});
