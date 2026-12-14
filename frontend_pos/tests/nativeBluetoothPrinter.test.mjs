import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// Run the actual wrapper with a mocked Capacitor boundary; no Android device is required.
const source = readFileSync(
  new URL("../src/utils/nativeBluetoothPrinter.ts", import.meta.url),
  "utf8",
);
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const loadPrinter = (plugin) => {
  const exports = {};
  vm.runInNewContext(javascript, {
    exports,
    btoa,
    require: (name) => {
      assert.equal(name, "@capacitor/core");
      return { Capacitor: {}, registerPlugin: () => plugin };
    },
  });
  return exports;
};

test("connection failure can fall back to B2 and print once", async () => {
  let calls = 0;
  let prints = 0;
  const printer = loadPrinter({
    print: async () => {
      if (++calls === 1) throw { message: "connection status=133" };
      prints++;
      return { printed: true };
    },
    printSpp: async () => assert.fail("SPP is unnecessary after B2 success"),
  });
  await printer.printNativeBluetoothBytes(new Uint8Array([1, 2]));
  assert.equal(calls, 2);
  assert.equal(prints, 1);
});

for (const uncertainAttempt of [1, 2]) {
  test(`uncertain delivery on BLE attempt ${uncertainAttempt} stops all fallback`, async () => {
    let calls = 0;
    const printer = loadPrinter({
      print: async () => {
        if (++calls === uncertainAttempt) {
          throw { code: "PRINT_DELIVERY_UNKNOWN", message: "write status=133; delivery uncertain" };
        }
        throw { message: "connect failed" };
      },
      printSpp: async () => assert.fail("An uncertain receipt must not be sent again over SPP"),
    });
    await assert.rejects(
      printer.printNativeBluetoothBytes(new Uint8Array([1])),
      /delivery uncertain/,
    );
    assert.equal(calls, uncertainAttempt);
  });
}

test("SPP fallback preserves the exact raster payload after safe BLE failures", async () => {
  const calls = [];
  const bytes = new Uint8Array([0x1b, 0x40, 0x1d, 0x76, 0x30, 0x00, 0xff, 0x80]);
  const printer = loadPrinter({
    print: async (options) => {
      calls.push(options);
      throw { message: "connect failed before writing" };
    },
    printSpp: async (options) => {
      calls.push(options);
      return { printed: true };
    },
  });
  await printer.printNativeBluetoothBytes(bytes);
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.deepEqual(Buffer.from(call.base64, "base64"), Buffer.from(bytes));
  }
});
