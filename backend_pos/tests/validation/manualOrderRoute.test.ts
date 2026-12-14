import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const routes = readFileSync(resolve(process.cwd(), "src/routes/order.routes.ts"), "utf8");

test("manual order creation is authenticated and uses the normal creation pipeline", () => {
  const manualRoute = 'router.post("/manual", requireAuth, handleCreateOrder)';
  assert.ok(routes.includes(manualRoute));
  assert.ok(routes.indexOf(manualRoute) < routes.indexOf('router.get("/:id"'));
  assert.equal(routes.includes('router.post("/manual", createOrderLimiter'), false);
});
