import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { renderConfiguration, injectDeployment } from "../../deploy/render/config.mjs";
import { createGateway } from "../../frontend_pos/scripts/hosted-gateway.mjs";
const input = {
  RENDER: "true",
  RENDER_SERVICE_ID: "srv-test123",
  RENDER_EXTERNAL_URL: "https://demo-test.onrender.com",
  PORT: "10000",
  RENDER_DATABASE_URL: `postgresql://pos_render_owner:${"a".repeat(64)}@dpg-test123-a:5432/pos_platform_render_demo`,
  JWT_SECRET: "b".repeat(64),
  DEMO_APP_DB_SECRET: "c".repeat(64),
  DEMO_COOKIE_SECRET: "d".repeat(64),
  DEMO_ACCESS_PASSWORD: "e".repeat(64),
};
test("Render launcher refuses normal databases, public hosts, incomplete metadata, collisions and short/reused secrets", () => {
  const config = renderConfiguration(input);
  assert.equal(new URL(config.appUrl).username, "pos_render_demo");
  assert.equal(config.apiEnv.HOST, "127.0.0.1");
  assert.equal("RENDER_DATABASE_URL" in config.apiEnv, false);
  assert.equal("DEMO_ACCESS_PASSWORD" in config.apiEnv, false);
  for (const override of [
    { RENDER: "false" },
    { RENDER_SERVICE_ID: "" },
    { RENDER_EXTERNAL_URL: "http://demo-test.onrender.com" },
    { RENDER_EXTERNAL_URL: "https://shop.example.test" },
    { PORT: "4000" },
    { PORT: "80" },
    { JWT_SECRET: "" },
    { DEMO_APP_DB_SECRET: input.JWT_SECRET },
    {
      RENDER_DATABASE_URL: input.RENDER_DATABASE_URL.replace(
        "pos_platform_render_demo",
        "production",
      ),
    },
    { RENDER_DATABASE_URL: input.RENDER_DATABASE_URL.replace("dpg-test123-a", "other.db.test") },
  ])
    assert.throws(() => renderConfiguration({ ...input, ...override }), /configuration refused/);
});
test("Render gateway health reflects dependencies and HTML injection preserves the existing access gate", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pos-render-gateway-"));
  await writeFile(
    join(directory, "index.html"),
    "<html><head></head><body>Fictional demo</body></html>",
  );
  let healthy = false;
  const config = renderConfiguration(input);
  const server = createGateway({
    origin: config.origin,
    password: config.accessPassword,
    secret: config.cookieSecret,
    webRoot: directory,
    healthCheck: async () => healthy,
    transformIndex: (html) => injectDeployment(html, config.origin),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  function request(path, { cookie, method = "GET", body = "" } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: {
            Host: "demo-test.onrender.com",
            "X-Forwarded-Proto": "https",
            Origin: config.origin,
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body
              ? {
                  "Content-Type": "application/x-www-form-urlencoded",
                  "Content-Length": Buffer.byteLength(body),
                }
              : {}),
          },
        },
        (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
        },
      );
      req.on("error", reject);
      req.end(body);
    });
  }
  try {
    assert.equal((await request("/health")).status, 503);
    healthy = true;
    assert.equal((await request("/health")).status, 200);
    assert.equal((await request("/api/v1/runtime")).status, 401);
    assert.equal((await request("/admin/kitchen")).status, 303);
    const login = await request("/_demo/access", {
      method: "POST",
      body: `password=${config.accessPassword}`,
    });
    const cookie = login.headers["set-cookie"][0].split(";")[0];
    const page = await request("/admin/kitchen", { cookie });
    assert.equal(page.status, 200);
    assert.match(page.text, /pos-render-deployment/);
    assert.equal(page.text.includes(config.apiEnv.JWT_SECRET), false);
    assert.equal(page.text.includes(config.appPassword), false);
    assert.equal(Number(page.headers["content-length"]), Buffer.byteLength(page.text));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true });
  }
});
