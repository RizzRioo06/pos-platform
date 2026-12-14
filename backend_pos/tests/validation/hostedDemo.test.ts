import assert from "node:assert/strict";
import test from "node:test";
import { readDeployment } from "../../src/config/deployment";
const hosted = {
  NODE_ENV: "production",
  DEMO_MODE: "true",
  DEMO_HOSTED: "true",
  DEPLOYMENT_ID: "pos-platform-hosted-demo",
  HOST: "0.0.0.0",
  PORT: "4000",
  DATABASE_URL: `postgresql://pos_hosted_demo:${"a".repeat(64)}@demo-db:5432/pos_platform_hosted_demo`,
  JWT_SECRET: "b".repeat(64),
  PUBLIC_BASE_URL: "https://demo.posproduct.net",
  CORS_ORIGIN: "https://demo.posproduct.net",
  UPLOAD_DIR: "/app/demo/uploads",
  REDIS_URL: "",
};
test("hosted demo requires exact dedicated role, container database, HTTPS origin and upload mount", () => {
  assert.equal(readDeployment(hosted).DEMO_HOSTED, true);
  for (const override of [
    { NODE_ENV: "development" },
    { DEMO_MODE: "false" },
    { DEMO_HOSTED: "false" },
    { DEMO_HOSTED: "yes" },
    { DEPLOYMENT_ID: "normal-shop" },
    { HOST: "127.0.0.1" },
    { DATABASE_URL: hosted.DATABASE_URL.replace("@demo-db:", "@production-db:") },
    { DATABASE_URL: hosted.DATABASE_URL.replace("/pos_platform_hosted_demo", "/production") },
    { DATABASE_URL: hosted.DATABASE_URL.replace("pos_hosted_demo:", "pos_demo_owner:") },
    { DATABASE_URL: hosted.DATABASE_URL + "?schema=other" },
    { UPLOAD_DIR: "/app/public/uploads" },
    { PUBLIC_BASE_URL: "http://demo.posproduct.net" },
    { CORS_ORIGIN: "https://other.posproduct.net" },
    { REDIS_URL: "redis://redis:6379" },
    { DEMO_WORKSPACE_ID: "a".repeat(32) },
  ])
    assert.throws(() => readDeployment({ ...hosted, ...override }));
});
