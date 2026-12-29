import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<main></main>", { url: "https://shop.example.test" });
const restore = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
const shared = await sharedUiLoader(React, jsx);
after(() => {
  restore();
  dom.window.close();
});

function load(file, modules = {}) {
  const exports = {};
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    window,
    document,
    AbortController,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name === "react-router-dom") return { Link: "a" };
      if (name === "lucide-react") return { RefreshCw: () => null };
      if (name.includes("/shared/ui/")) return shared(name);
      if (name.endsWith("/utils/format")) return load("utils/format.ts");
      if (name.endsWith("/utils/errors")) return { getErrorMessage: (error) => error.message };
      if (name.endsWith("/loyaltyApi")) return modules.loyaltyApi;
      if (name.endsWith("/LoyaltySettings")) return modules.LoyaltySettings;
      if (name.endsWith("/MemberLoyalty")) return modules.MemberLoyalty;
      if (name.endsWith("/customerProfileApi")) return modules.customerProfileApi;
      if (name.endsWith("/CustomerDirectory")) return modules.CustomerDirectory;
      if (name === "./client") return { api: modules.api };
      throw Error("Unknown dependency " + name);
    },
  });
  return exports;
}

const act = async (fn) =>
  React.act(async () => {
    await fn();
  });
const click = async (label) => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    b.textContent.trim().startsWith(label),
  );
  assert.ok(button, "Expected " + label);
  await act(() => button.click());
};
const tick = () => act(() => new Promise((resolve) => window.setTimeout(resolve, 15)));
const profile = {
  id: "customer-id",
  name: "Test Buyer",
  isActive: true,
  version: 1,
  email: null,
  phone: null,
};
const response = (data) => ({ data: { data } });
async function mount(file, api, props = {}) {
  const modules = { api };
  modules.loyaltyApi = load("api/loyaltyApi.ts", modules);
  modules.LoyaltySettings = load("features/admin/components/LoyaltySettings.tsx", modules);
  modules.MemberLoyalty = load("features/admin/components/MemberLoyalty.tsx", modules);
  modules.customerProfileApi = load("api/customerProfileApi.ts", modules);
  modules.CustomerDirectory = load("features/admin/components/CustomerDirectory.tsx", modules);
  const component = load("features/admin/" + file + ".tsx", modules)[file.split("/").at(-1)];
  const root = createRoot(document.querySelector("main"));
  await act(() => root.render(React.createElement(component, props)));
  await tick();
  return () => act(() => root.unmount());
}

test("directory shows historical sales, shared refund caveat, edits and archives", async () => {
  let customer = { ...profile };
  const requests = [];
  const date = "2026-01-01T01:00:00Z";
  const close = await mount("pages/CustomersPage", {
    post: async (path, body) => {
      requests.push([path, body.archived]);
      return response({ customers: [customer], nextCursor: null });
    },
    get: async () =>
      response({
        customer,
        summary: { orders: 1, gross: "105.00", lastPurchase: date },
        nextCursor: null,
        purchases: [
          {
            id: "order",
            orderNumber: "Sale 1",
            orderType: "TAKEAWAY",
            total: "105.00",
            discount: "10.00",
            refund: "12.25",
            sharedRefund: true,
            purchasedAt: date,
            items: [
              {
                name: "Original product",
                sku: "S42",
                quantity: 2,
                total: "105.00",
                returns: [{ quantity: 1, replacementSku: "S43" }],
              },
            ],
          },
        ],
      }),
    patch: async (path, body) => {
      assert.equal(path, "/api/v1/customers/customer-id");
      assert.equal(body.version, 1);
      assert.equal(body.isActive, false);
      customer = { ...customer, ...body, version: 2 };
      return response(customer);
    },
  });
  try {
    await click(profile.name);
    const text = document.body.textContent;
    for (const expected of [
      "Before refunds",
      "Original product",
      "S42",
      "exchanged for S43",
      "Refunded",
      "12.25",
      "shared bill refund",
    ])
      assert(text.includes(expected), expected);
    await click("Edit customer");
    await act(() => document.querySelector('[type="checkbox"]').click());
    await click("Save customer");
    await tick();
    assert.match(document.body.textContent, /Test Buyer \(archived\)/);
    assert.deepEqual(requests.at(-1), ["/api/v1/customers/search", true]);
  } finally {
    await close();
  }
});

test("order detail loads the link on demand and requires confirmation to unlink", async () => {
  const writes = [];
  let reads = 0;
  const close = await mount(
    "components/OrderCustomer",
    {
      get: async () => {
        reads++;
        return response({ id: "revision", customer: profile });
      },
      put: async (path, body) => {
        writes.push([path, JSON.parse(JSON.stringify(body))]);
        return response(null);
      },
    },
    { orderId: "order" },
  );
  try {
    assert.equal(reads, 0);
    await click("Customer profile");
    assert.equal(reads, 1);
    await click("Unlink");
    assert.equal(writes.length, 0);
    await click("Confirm unlink");
    assert.deepEqual(writes, [
      ["/api/v1/customers/orders/order", { customer: null, expectedLinkId: "revision" }],
    ]);
    assert(!document.body.textContent.includes(profile.name));
  } finally {
    await close();
  }
});

const program = {
  version: 3,
  enabled: true,
  spendPerPoint: 10,
  tiers: [
    { name: "Member", points: 0 },
    { name: "Gold", points: 20 },
  ],
  rewards: [
    { name: "Gift", points: 7 },
    { name: "Service", points: 25 },
  ],
};
function loyalty() {
  return {
    program,
    profileVersion: 1,
    profileActive: true,
    nextCursor: null,
    member: {
      version: 4,
      active: true,
      earned: 12,
      balance: 12,
      joinedAt: "2026-12-01T12:00:00Z",
      tier: program.tiers[0],
      nextTier: program.tiers[1],
    },
    entries: [
      {
        id: 1,
        createdAt: "2026-12-01T13:00:00Z",
        action: "EARN",
        orderNumber: "Order test",
        points: 12,
      },
    ],
  };
}
function fill(input, value) {
  return act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(
      input,
      value,
    );
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

test("shop can configure custom reward costs and tiers in Customers", async () => {
  let saved;
  const close = await mount("pages/CustomersPage", {
    get: async (path) => {
      assert.equal(path, "/api/v1/loyalty/program");
      return response({ ...program, enabled: false, rewards: [] });
    },
    post: async () => response({ customers: [], nextCursor: null }),
    put: async (path, body) => {
      saved = JSON.parse(JSON.stringify(body));
      return response(saved);
    },
  });
  try {
    await click("Loyalty settings");
    await act(() => document.querySelector('[type="checkbox"]').click());
    await click("Add reward");
    await fill(document.querySelector('[aria-label="Reward 1 name"]'), "Shoe care");
    await fill(document.querySelector('[aria-label="Reward 1 points"]'), "15");
    await fill(document.querySelector('[aria-label="Tier 2 points"]'), "40");
    await click("Save rules");
    assert.equal(saved.version, 3);
    assert.equal(saved.enabled, true);
    assert.deepEqual(saved.rewards, [{ name: "Shoe care", points: 15 }]);
    assert.equal(saved.tiers[1].points, 40);
    assert.equal(document.querySelector('[role="dialog"]'), null);
  } finally {
    await close();
  }
});

test("profile confirms redemption, uses reviewed versions, and refreshes after a lost response", async () => {
  const history = loyalty();
  const writes = [];
  const close = await mount("pages/CustomersPage", {
    get: async (path) =>
      path.includes("/loyalty/")
        ? response(history)
        : response({
            customer: profile,
            summary: { orders: 0, gross: "0", lastPurchase: null },
            purchases: [],
            nextCursor: null,
          }),
    post: async (path, body) => {
      if (path.endsWith("/search")) return response({ customers: [profile], nextCursor: null });
      writes.push(JSON.parse(JSON.stringify(body)));
      if (body.action === "REDEEM") {
        history.member = { ...history.member, balance: 5, version: 5 };
        history.entries.unshift({
          id: 2,
          action: "REDEEM",
          points: -7,
          reward: "Gift",
          createdAt: "2026-12-02T12:00:00Z",
        });
        throw new Error("No response");
      }
      history.member = { ...history.member, balance: 12, version: 6 };
      history.entries[0].reversed = true;
      return response(history);
    },
  });
  try {
    await click(profile.name);
    await click("Loyalty & rewards");
    assert.match(document.body.textContent, /8 more points to Gold/);
    const buttons = [...document.querySelectorAll("button")].filter(
      (b) => b.textContent === "Redeem",
    );
    assert.equal(buttons.length, 2);
    assert.equal(buttons[1].disabled, true);
    await click("Redeem");
    await click("Cancel");
    assert.equal(writes.length, 0);
    await click("Redeem");
    await click("Confirm redemption");
    assert.match(document.body.textContent, /No response/);
    assert.deepEqual(writes[0], {
      action: "REDEEM",
      reward: "Gift",
      programVersion: 3,
      memberVersion: 4,
      profileVersion: 1,
    });
    await click("Refresh loyalty");
    assert.match(document.body.textContent, /5 points/);
    await click("Undo");
    await click("Reverse redemption");
    assert.equal(writes[1].entryId, 2);
    assert.equal(writes[1].memberVersion, 5);
    assert.match(document.body.textContent, /12 points remaining/);
  } finally {
    await close();
  }
});

test("membership enrollment asks for confirmation and disabled programs hide earning actions", async () => {
  const actions = [];
  for (const enabled of [false, true]) {
    const close = await mount(
      "components/MemberLoyalty",
      {
        get: async () =>
          response({ ...loyalty(), program: { ...program, enabled }, member: null, entries: [] }),
        post: async (path, body) => {
          actions.push(body.action);
          return response(loyalty());
        },
      },
      { id: profile.id, onBusy: () => {} },
    );
    try {
      if (!enabled) {
        assert.match(document.body.textContent, /Loyalty is off/);
        assert.doesNotMatch(document.body.textContent, /Enroll customer/);
      } else {
        await click("Enroll customer");
        assert.equal(actions.length, 0);
        await click("Confirm enrollment");
        assert.deepEqual(actions, ["ENROLL"]);
        assert.match(document.body.textContent, /Pause membership/);
      }
    } finally {
      await close();
    }
  }
});
