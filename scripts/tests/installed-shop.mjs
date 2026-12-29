import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";

// Called only inside the disposable installation network, with a newly built API.
export async function verifyInstalledShop() {
  assert.ok(
    Object.values(networkInterfaces())
      .flat()
      .every((address) => address.internal),
  );
  process.chdir("backend_pos");
  process.loadEnvFile(".env");
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  const { default: app } = await import("../../backend_pos/dist/src/app.js");
  const { prisma } = await import("../../backend_pos/dist/src/config/prisma.js");
  const server = createServer(app.default);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let token;
  async function request(path, method = "GET", body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: "Bearer " + token }),
      },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 200, method + " " + path);
    return (await response.json()).data;
  }
  try {
    assert.equal(Number(process.versions.node.split(".")[0]), 22);
    const login = await request("auth/login", "POST", { email, password });
    token = login.token;
    assert.ok(token);
    assert.equal((await request("auth/me")).role, "ADMIN");
    const initial = await request("settings/setup");
    assert.equal(initial.usesDefaultName, true);
    assert.equal(initial.catalog.active, 0);
    assert.equal(initial.tables.total, 0);
    assert.equal(await prisma.order.count(), 0);
    const { settings, suggestions } = await request("settings/ordering");
    let current = { ...settings, acceptPromptPay: false, printReceiptByDefault: false };
    for (const name of ["retail", "mixed", "cafe", "restaurant"]) {
      const draft = { ...current, ...suggestions[name] };
      current = await request("settings/ordering", "PATCH", draft);
      const setup = await request("settings/setup");
      assert.equal(setup.workflow, name);
      assert.equal(setup.validOrdering, true);
      assert.equal(Boolean(setup.tables), draft.tableOrdering);
      assert.equal(Boolean(setup.kitchen), draft.automaticKitchen);
      assert.deepEqual(setup.ordering, { ...draft, version: draft.version + 1 });
    }
    console.log(
      "PASS: first login, empty shop, four saved workflows and preserved tender and receipt choices.",
    );
  } finally {
    server.close();
    await prisma.$disconnect();
  }
}
