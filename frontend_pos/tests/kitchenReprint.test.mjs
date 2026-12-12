import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(
  new URL("../src/utils/kitchenReprintIntent.ts", import.meta.url),
  "utf8",
);
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
vm.runInNewContext(javascript, { exports, crypto: globalThis.crypto });
const { KitchenReprintIntents } = exports;
const legacyExports = {};
let fallbackSeed = 0;
vm.runInNewContext(javascript, {
  exports: legacyExports,
  crypto: {
    getRandomValues(bytes) {
      for (let index = 0; index < bytes.length; index++) bytes[index] = (index + fallbackSeed++) & 0xff;
      return bytes;
    },
  },
});
const LegacyWebViewKitchenReprintIntents = legacyExports.KitchenReprintIntents;
const storage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};
const preview = {
  previewToken: "signed-review",
  expiresAt: "2030-01-01T00:00:00Z",
  orders: [{ id: "current-order", items: [{ id: "current-item" }] }],
};
const draft = {
  reason: "Verified damaged paper",
  sameSeatingConfirmed: false,
  paperSize: "80mm",
  kitchenLanguage: "EN",
};
const job = { id: "one-job", status: "QUEUED" };

test("Android WebView without crypto.randomUUID uses secure random values", async () => {
  const intents = new LegacyWebViewKitchenReprintIntents(storage());
  let request;
  await intents.submit("table-a", draft, preview, async (value) => {
    request = value;
    return job;
  });
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  assert.match(request.intentId, uuidPattern);
  assert.match(request.deviceId, uuidPattern);
  assert.notEqual(request.intentId, request.deviceId);
});

test("rapid repeated clicks under a slow response make one request for the session", async () => {
  const intents = new KitchenReprintIntents(storage());
  let finish;
  let calls = 0;
  const first = intents.submit("table-a", draft, preview, async () => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  assert.equal(intents.busy("table-a"), true);
  assert.equal(
    await intents.submit("table-a", draft, preview, async () => {
      assert.fail("duplicate request");
    }),
    null,
  );
  assert.equal(await intents.submit("table-b", draft, preview, async () => job), job);
  finish(job);
  assert.equal(await first, job);
  assert.equal(calls, 1);
  assert.equal(intents.busy("table-a"), false);
});

test("lost responses survive remount/reload and retain exactly the intent and body", async () => {
  const saved = storage();
  const first = new KitchenReprintIntents(saved);
  let committed;
  await assert.rejects(
    first.submit("table-a", draft, preview, async (request) => {
      committed = structuredClone(request);
      throw Error("response lost");
    }),
  );
  const reloaded = new KitchenReprintIntents(saved);
  let retried;
  await reloaded.submit(
    "table-a",
    { ...draft, reason: "Changed draft must be ignored" },
    { ...preview, previewToken: "different" },
    async (request) => {
      retried = structuredClone(request);
      return job;
    },
  );
  assert.deepEqual(retried, committed);
  assert.equal(reloaded.pending("table-a"), null);
});

test("two browser tabs retrying a retained intent reuse one key; a deliberate later reprint gets a new key", async () => {
  const saved = storage();
  const a = new KitchenReprintIntents(saved);
  const b = new KitchenReprintIntents(saved);
  const seen = [];
  let finish;
  const first = a.submit("table-a", draft, preview, async (request) => {
    seen.push(request.intentId);
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  await b.submit("table-a", draft, preview, async (request) => {
    seen.push(request.intentId);
    return job;
  });
  finish(job);
  await first;
  assert.equal(new Set(seen).size, 1);
  await a.submit("table-a", draft, preview, async (request) => {
    assert.notEqual(request.intentId, seen[0]);
    return job;
  });
});

test("reused table cannot silently substitute current orders into an unresolved earlier intent", async () => {
  const saved = storage();
  const intents = new KitchenReprintIntents(saved);
  let original;
  await assert.rejects(
    intents.submit("table-a", draft, preview, async (request) => {
      original = structuredClone(request);
      throw Error("lost");
    }),
  );
  const differentSeating = {
    ...preview,
    orders: [{ id: "next-seating-order" }],
    previewToken: "next-seating-review",
  };
  await intents.submit("table-a", draft, differentSeating, async (request) => {
    assert.deepEqual(structuredClone(request), original);
    return job;
  });
});

test("refreshing a rejected review retains intent ID; storage failure prevents all sends", async () => {
  const intents = new KitchenReprintIntents(storage());
  await assert.rejects(
    intents.submit("table-a", draft, preview, async () => {
      throw Error("expired");
    }),
  );
  const id = intents.pending("table-a").request.intentId;
  intents.refresh("table-a", { ...preview, previewToken: "refreshed" });
  assert.equal(intents.pending("table-a").request.intentId, id);
  assert.equal(intents.pending("table-a").request.previewToken, "refreshed");
  const broken = new KitchenReprintIntents({
    getItem: () => null,
    setItem() {
      throw Error("storage full");
    },
    removeItem() {},
  });
  await assert.rejects(
    broken.submit("table-a", draft, preview, async () => {
      assert.fail("must persist before POST");
    }),
    /storage full/,
  );
});
