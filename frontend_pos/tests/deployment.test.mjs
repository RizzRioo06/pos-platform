import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { localConfiguration } from "../../scripts/local-config.mjs";

const exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(new URL("../src/config/deployment.ts", import.meta.url), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText,
  { exports, URL },
);
const read = exports.readFrontendDeployment;
const input = {
  VITE_DEPLOYMENT_MODE: "local",
  VITE_DEPLOYMENT_ID: "local-test",
  VITE_API_BASE_URL: "http://127.0.0.1:4000",
  VITE_CUSTOMER_BASE_URL: "http://127.0.0.1:5173",
};

test("visitor browser configuration cannot mix workspace origins or normal shop configuration", () => {
  const id = "a".repeat(32);
  const config = {
    ...input,
    VITE_DEMO_MODE: "true",
    VITE_DEMO_WORKSPACE_ID: id,
    VITE_DEPLOYMENT_ID: `visitor-${id}`,
    VITE_API_BASE_URL: "http://127.0.0.1:5200",
    VITE_CUSTOMER_BASE_URL: "http://127.0.0.1:5200",
  };
  assert.equal(read(config).workspaceId, id);
  for (const patch of [
    { VITE_DEMO_MODE: "false" },
    { VITE_DEMO_WORKSPACE_ID: "" },
    { VITE_DEMO_WORKSPACE_ID: "../other" },
    { VITE_API_BASE_URL: "http://127.0.0.1:5201" },
    { VITE_CUSTOMER_BASE_URL: "http://127.0.0.1:5204" },
    { VITE_SOCKET_URL: "http://127.0.0.1:4002" },
    { VITE_ADMIN_HOST: "localhost" },
  ])
    assert.throws(() => read({ ...config, ...patch }));
});

test("one configured deployment supplies API, socket, public and catalogue origins", () => {
  const config = read(input);
  assert.equal(config.apiUrl, input.VITE_API_BASE_URL);
  assert.equal(config.socketUrl, config.apiUrl);
  assert.equal(config.catalogue.length, 1);
  assert.equal(config.catalogue[0].apiUrl, config.apiUrl);
  assert.equal(config.defaultShop, "main");
  assert.equal(config.publicIndexing, false);
});

test("frontend fails before requests for missing URLs, placeholders, credentials and remote local targets", () => {
  for (const override of [
    { VITE_DEPLOYMENT_MODE: "" },
    { VITE_DEPLOYMENT_ID: "" },
    { VITE_API_BASE_URL: "" },
    { VITE_API_BASE_URL: "https://api.example.invalid" },
    { VITE_CUSTOMER_BASE_URL: "http://127.attacker.test" },
    { VITE_SOCKET_URL: "https://remote.example.test" },
    { VITE_API_BASE_URL: "http://127.0.0.1/api" },
    { VITE_ADMIN_HOST: "https://admin.example.test" },
  ])
    assert.throws(() => read({ ...input, ...override }), /Invalid configuration/);
  const sensitive = "never-print-this";
  try {
    read({ ...input, VITE_API_BASE_URL: `https://user:${sensitive}@api.example.test` });
    assert.fail();
  } catch (e) {
    assert.ok(!e.message.includes(sensitive));
  }
});

test("production frontend requires HTTPS and supports distinct socket and catalogue services", () => {
  assert.throws(() => read({ ...input, VITE_DEPLOYMENT_MODE: "production" }), /HTTPS/);
  const config = read({
    ...input,
    VITE_DEPLOYMENT_MODE: "production",
    VITE_API_BASE_URL: "https://api.example.test",
    VITE_SOCKET_URL: "https://socket.example.test",
    VITE_CUSTOMER_BASE_URL: "https://shop.example.test",
    VITE_PUBLIC_SHOPS: JSON.stringify([
      { id: "other", label: "Other shop", apiUrl: "https://api2.example.test" },
    ]),
    VITE_PUBLIC_INDEXING: "true",
  });
  assert.equal(config.socketUrl, "https://socket.example.test");
  assert.equal(config.catalogue[0].apiUrl, "https://api2.example.test");
  assert.equal(config.publicIndexing, true);
});

test("local generator separates secrets from browser values and uses independent dev/test databases", () => {
  const files = localConfiguration();
  const browser = files["frontend_pos/.env.local"];
  assert.ok(!/PASSWORD|JWT_SECRET|DATABASE_URL/.test(browser));
  assert.ok(files["backend_pos/.env"].includes("127.0.0.1:55432/pos_local"));
  assert.ok(files["backend_pos/.env.test"].includes("127.0.0.1:55433/pos_platform_test"));
  const second = localConfiguration();
  assert.ok(
    files["backend_pos/.env"] !== second["backend_pos/.env"],
    "fresh secrets required for each setup",
  );
});

test("changing deployment on the same browser origin cannot reuse another deployment's login", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const source = readFileSync(new URL("../src/api/client.ts", import.meta.url), "utf8").replaceAll(
    "import.meta.env",
    "__env",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const load = (id) => {
    const exports = {};
    vm.runInNewContext(code, {
      exports,
      __env: {},
      localStorage: storage,
      sessionStorage: storage,
      require: (name) =>
        name === "axios"
          ? { create: () => ({ interceptors: { request: { use() {} }, response: { use() {} } } }) }
          : {
              deployment: {
                id,
                apiUrl: "https://api.example.test",
                socketUrl: "https://api.example.test",
              },
            },
    });
    return exports;
  };
  const first = load("first-shop"),
    second = load("second-shop");
  first.authStorage.setToken("fictional-first-token");
  assert.equal(second.authStorage.getToken(), null);
  second.authStorage.setToken("fictional-second-token");
  first.authStorage.clearToken();
  assert.equal(second.authStorage.getToken(), "fictional-second-token");
});

test("public catalogue rejects malformed, duplicate, insecure or unknown-default deployments", () => {
  for (const entries of [
    "invalid",
    "[]",
    "{}",
    JSON.stringify([{ id: "one", label: "One", apiUrl: "https://remote.example.test" }]),
    JSON.stringify([{ id: "one", label: "", apiUrl: input.VITE_API_BASE_URL }]),
    JSON.stringify([
      { id: "one", label: "One", apiUrl: input.VITE_API_BASE_URL },
      { id: "one", label: "Other", apiUrl: input.VITE_API_BASE_URL },
    ]),
  ]) {
    assert.throws(() => read({ ...input, VITE_PUBLIC_SHOPS: entries }), /Invalid configuration/);
  }
  assert.throws(
    () => read({ ...input, VITE_PUBLIC_DEFAULT_SHOP: "missing" }),
    /Invalid configuration/,
  );
  const custom = read({
    ...input,
    VITE_PUBLIC_SHOPS: JSON.stringify([
      { id: "tea", label: "Tea shop", apiUrl: input.VITE_API_BASE_URL },
    ]),
  });
  assert.equal(custom.defaultShop, "tea");
});

test("demo browser mode accepts only its dedicated local deployment and refuses hosted or mixed targets", () => {
  const demo = {
    ...input,
    VITE_DEPLOYMENT_ID: "pos-platform-demo",
    VITE_DEMO_MODE: "true",
    VITE_API_BASE_URL: "http://127.0.0.1:4002",
    VITE_CUSTOMER_BASE_URL: "http://127.0.0.1:5175",
  };
  assert.equal(read(demo).demoMode, true);
  assert.equal(read(demo).publicIndexing, false);
  for (const change of [
    { VITE_DEPLOYMENT_ID: "shop-local" },
    { VITE_API_BASE_URL: input.VITE_API_BASE_URL },
    { VITE_SOCKET_URL: input.VITE_API_BASE_URL },
    { VITE_CUSTOMER_BASE_URL: input.VITE_CUSTOMER_BASE_URL },
    { VITE_DEMO_MODE: "yes" },
    {
      VITE_PUBLIC_SHOPS: JSON.stringify([
        { id: "other", label: "Other", apiUrl: input.VITE_API_BASE_URL },
      ]),
    },
  ])
    assert.throws(() => read({ ...demo, ...change }), /Invalid configuration/);
});

test("hosted demo browser uses one HTTPS origin and cannot silently become a normal shop", () => {
  const hosted = {
    VITE_DEPLOYMENT_MODE: "production",
    VITE_DEPLOYMENT_ID: "pos-platform-hosted-demo",
    VITE_DEMO_MODE: "true",
    VITE_DEMO_HOSTED: "true",
    VITE_API_BASE_URL: "https://demo.posproduct.net",
    VITE_CUSTOMER_BASE_URL: "https://demo.posproduct.net",
  };
  assert.equal(read(hosted).hostedDemo, true);
  assert.equal(read(hosted).publicIndexing, false);
  for (const override of [
    { VITE_DEMO_MODE: "false" },
    { VITE_DEMO_HOSTED: "false" },
    { VITE_DEMO_HOSTED: "yes" },
    { VITE_API_BASE_URL: "https://production.posproduct.net" },
    { VITE_SOCKET_URL: "https://production.posproduct.net" },
    { VITE_ADMIN_HOST: "demo.posproduct.net" },
    { VITE_DEMO_WORKSPACE_ID: "a".repeat(32) },
  ])
    assert.throws(() => read({ ...hosted, ...override }));
});

test("LAN demo launch aligns browser API, socket and QR origins and refuses mixed or public targets", async () => {
  const { demoLanOverrides } = await import("../../scripts/demo-lan.mjs");
  const overrides = demoLanOverrides("192.168.1.20");
  const lan = {
    ...input,
    VITE_DEMO_MODE: "true",
    VITE_DEPLOYMENT_ID: "pos-platform-demo",
    ...overrides.frontend,
  };
  assert.equal(read(lan).apiUrl, "http://192.168.1.20:4002");
  assert.equal(read(lan).publicUrl, overrides.backend.QR_BASE_URL);
  assert.equal(overrides.backend.HOST, "192.168.1.20");
  assert.equal("DATABASE_URL" in overrides.backend, false);
  for (const override of [
    { VITE_DEMO_LAN_HOST: "" },
    { VITE_DEMO_LAN_HOST: "8.8.8.8" },
    { VITE_DEMO_MODE: "false" },
    { VITE_DEMO_HOSTED: "true" },
    { VITE_API_BASE_URL: "http://127.0.0.1:4002" },
    { VITE_SOCKET_URL: "http://192.168.1.21:4002" },
    { VITE_CUSTOMER_BASE_URL: "http://192.168.1.21:5175" },
  ])
    assert.throws(() => read({ ...lan, ...override }), /Invalid configuration/);
  for (const host of [
    "0.0.0.0",
    "127.0.0.1",
    "8.8.8.8",
    "192.168.1.999",
    "localhost",
    "192.168.01.20",
  ])
    assert.throws(() => demoLanOverrides(host), /private IPv4/);
});

test("Render browser configuration requires an injected matching protected same-origin demo", async () => {
  const { frontendConfiguration, injectDeployment, BUILD_ORIGIN } =
    await import("../../deploy/render/config.mjs");
  const origin = "https://pos-demo-abc.onrender.com",
    config = frontendConfiguration(origin);
  assert.equal(read(config).renderDemo, true);
  for (const changes of [
    { VITE_DEMO_RENDER: "false" },
    { VITE_DEMO_RENDER: "yes" },
    { VITE_DEMO_HOSTED: "false" },
    { VITE_DEMO_MODE: "false" },
    { VITE_DEPLOYMENT_ID: "normal-shop" },
    { VITE_API_BASE_URL: "https://other.onrender.com" },
    { VITE_CUSTOMER_BASE_URL: "https://shop.example.test" },
  ])
    assert.throws(() => read({ ...config, ...changes }), /Invalid configuration/);
  const html = injectDeployment(
    `<html><head><link href="${BUILD_ORIGIN}/"></head><body></body></html>`,
    origin,
  );
  assert.match(html, /pos-render-deployment/);
  assert.equal(html.includes(BUILD_ORIGIN), false);
  const injected = JSON.parse(html.match(/id="pos-render-deployment">(.*?)<\/script>/)[1]);
  assert.equal(injected.VITE_API_BASE_URL, origin);
  assert.equal(
    Object.keys(injected).every((key) => key.startsWith("VITE_")),
    true,
  );
  const source = ts.transpileModule(
    readFileSync(new URL("../src/config/runtime.ts", import.meta.url), "utf8").replaceAll(
      "import.meta.env",
      "__env",
    ),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const run = (data, actualOrigin = origin) =>
    vm.runInNewContext(source, {
      exports: {},
      __env: { VITE_DEMO_RENDER_BUILD: "true" },
      document: { getElementById: () => ({ textContent: JSON.stringify(data) }) },
      window: { location: { origin: actualOrigin } },
      require: () => exports,
    });
  assert.doesNotThrow(() => run(injected));
  assert.throws(() => run(null), /Render demo build/);
  assert.throws(() => run(injected, "https://other.onrender.com"), /origin mismatch/);
});
