import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const loadSocketModule = () => {
  const calls = [];
  const exports = {};
  const source = readFileSync(new URL("../src/lib/socket.ts", import.meta.url), "utf8").replaceAll(
    "import.meta.env.DEV",
    "false",
  );
  const javascript = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  vm.runInNewContext(javascript, {
    exports,
    require: (name) => {
      if (name === "socket.io-client") {
        return {
          io: (url, options) => {
            calls.push({ url, options });
            return {
              connected: false,
              on() {},
              removeAllListeners() {},
              disconnect() {},
              io: { on() {} },
            };
          },
        };
      }
      if (name.endsWith("api/client")) {
        return {
          SOCKET_BASE_URL: "https://pos.test",
          authStorage: { getToken: () => "signed-staff-token" },
        };
      }
      throw Error(`Unexpected dependency ${name}`);
    },
  });

  return { socketModule: exports, calls };
};

test("staff sockets use the protected namespace and current login token", () => {
  const { socketModule, calls } = loadSocketModule();
  socketModule.createAppSocket({ label: "admin-orders" });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://pos.test/staff");
  assert.equal(calls[0].options.auth.token, "signed-staff-token");
});

test("customer sockets use the customer namespace without a staff token", () => {
  const { socketModule, calls } = loadSocketModule();
  const tableId = "11111111-1111-4111-8111-111111111111";
  const orderId = "22222222-2222-4222-8222-222222222222";

  socketModule.createAppSocket({
    label: "customer-orders",
    audience: "customer",
    customerSubscription: { tableId, orderIds: [orderId] },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://pos.test/customer");
  assert.equal(calls[0].options.auth.tableId, tableId);
  assert.deepEqual(Array.from(calls[0].options.auth.orderIds), [orderId]);
  assert.equal("token" in calls[0].options.auth, false);
});
