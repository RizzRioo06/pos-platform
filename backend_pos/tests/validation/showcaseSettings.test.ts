import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response, NextFunction } from "express";
import { prisma } from "../../src/config/prisma";
import router from "../../src/routes/settings.routes";
import { signToken } from "../../src/utils/jwt";
import { updateShowcaseSettingsSchema } from "../../src/validators/settings.validator";
import { updateShopSettings } from "../../src/services/settings.service";

test("public price visibility accepts only a real boolean and no unrelated settings", () => {
  assert.deepEqual(updateShowcaseSettingsSchema.parse({ showPublicPrices: false }), {
    showPublicPrices: false,
  });
  for (const value of [
    {},
    { showPublicPrices: "false" },
    { showPublicPrices: null },
    { showPublicPrices: true, wifiPassword: "private" },
  ]) {
    assert.equal(updateShowcaseSettingsSchema.safeParse(value).success, false);
  }
});

test("showcase settings persist with admin authorization and public reads expose only the price preference", async (context) => {
  let row: Record<string, unknown> = {
    showPublicPrices: true,
    wifiPassword: "private",
    name: "Shop",
  };
  let writes = 0;
  const model = prisma.shopSettings as any;
  const originals = { findUnique: model.findUnique, upsert: model.upsert };
  context.after(() => {
    Object.assign(model, originals);
  });
  model.findUnique = async (args: any) => {
    assert.deepEqual(args.select, { showPublicPrices: true });
    return { showPublicPrices: row.showPublicPrices };
  };
  model.upsert = async (args: any) => {
    writes++;
    row = { ...row, ...args.update };
    return args.select ? { showPublicPrices: row.showPublicPrices } : row;
  };
  const invoke = async (method: string, role?: "ADMIN" | "WAITER", body = {}) => {
    const route = (router as any).stack.find(
      (layer: any) => layer.route?.path === "/showcase" && layer.route.methods[method],
    ).route;
    const req = {
      body,
      headers: role ? { authorization: `Bearer ${signToken({ sub: "staff", role }, "5m")}` } : {},
    } as Request;
    let result: any;
    const headers: Record<string, string> = {};
    const res = {
      setHeader: (key: string, value: string) => {
        headers[key] = value;
      },
      status: () => res,
      json: (value: unknown) => {
        result = value;
      },
    } as unknown as Response;
    let error: any;
    for (const layer of route.stack) {
      await layer.handle(req, res, ((cause?: unknown) => {
        error = cause;
      }) as NextFunction);
      if (error || result) break;
    }
    return { result, error, headers };
  };
  assert.equal(
    (await invoke("patch", undefined, { showPublicPrices: false })).error.statusCode,
    401,
  );
  assert.equal(
    (await invoke("patch", "WAITER", { showPublicPrices: false })).error.statusCode,
    403,
  );
  assert.equal(writes, 0);
  assert.ok((await invoke("patch", "ADMIN", { showPublicPrices: "false" })).error);
  assert.equal(writes, 0);
  assert.deepEqual((await invoke("patch", "ADMIN", { showPublicPrices: false })).result.data, {
    showPublicPrices: false,
  });
  const publicResult = await invoke("get");
  assert.deepEqual(publicResult.result.data, { showPublicPrices: false });
  assert.equal(publicResult.headers["Cache-Control"], "no-store");
  // Saving an unrelated shop profile must not re-enable public prices.
  await updateShopSettings({ name: "Renamed shop" });
  assert.equal(row.showPublicPrices, false);
  assert.deepEqual((await invoke("patch", "ADMIN", { showPublicPrices: true })).result.data, {
    showPublicPrices: true,
  });
});
