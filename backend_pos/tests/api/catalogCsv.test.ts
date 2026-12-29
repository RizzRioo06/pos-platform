import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

const actorId = randomUUID(),
  otherId = randomUUID(),
  prefix = "CSV-" + randomUUID().slice(0, 12);
const admin = signToken({ sub: actorId, role: "ADMIN" }),
  other = signToken({ sub: otherId, role: "ADMIN" }),
  waiter = signToken({ sub: actorId, role: "WAITER" });
const basic = "category,nameEn,price,sendToKitchen",
  header =
    basic +
    ",sku,barcode,productCode,variantSize,variantColor,stock,initialStock,isAvailable,descriptionEn";
const category = prefix + " Shoes";
const barcode = "000" + prefix;
const item =
  category +
  ",Runner,49.75,false," +
  prefix +
  "-a," +
  barcode +
  "," +
  prefix +
  ',38,Blue,3,9,true,"Soft, ""wide""\r\nfit"';
let server: TestServer;
before(async () => {
  assertSafeTestDatabase();
  server = await startTestServer();
});
after(async () => {
  assertSafeTestDatabase();
  await prisma.menuItem.deleteMany({ where: { category: { nameEn: { startsWith: prefix } } } });
  await prisma.category.deleteMany({ where: { nameEn: { startsWith: prefix } } });
  await prisma.auditEvent.deleteMany({ where: { actorId: { in: [actorId, otherId] } } });
  await server?.close();
  await prisma.$disconnect();
});
async function api(path: string, body?: unknown, token = admin) {
  const response = await fetch(server.baseUrl + "/api/v1/catalog/csv" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, ...((await response.json()) as any) };
}
const input = (csv: string, createCategories = false) => ({ csv, createCategories });
const preview = async (csv: string, createCategories = true) => {
  const result = await api("/preview", input(csv, createCategories));
  assert.equal(result.status, 200, result.message);
  return result.data;
};

test("admin only, strict headers, quoting, type and size limits", async () => {
  const body = input(basic + "\n" + category + ",Test,3,true");
  for (const token of ["", waiter]) {
    for (const path of ["", "/preview", "/import"])
      assert.equal((await api(path, path ? body : undefined, token)).status, token ? 403 : 401);
  }
  const format = (await api("")).data;
  assert.equal(format.required.join(","), basic);
  for (const csv of [
    basic,
    basic + ",nameEn\na,b,1,true,c",
    basic + ",unknown\na,b,1,true,x",
    "category,nameEn,price\na,b,1",
    basic + '\na,"b,2,true',
    basic + '\na,"b"c,2,false',
    basic + '\na,b"c,1,true',
    basic + "\n" + "a,b,5,false\n".repeat(format.maxRows + 1),
    "ဖ".repeat(Math.ceil(format.maxBytes / 3) + 1),
  ]) {
    assert.equal((await api("/preview", input(csv))).status, 400);
  }
  const invalid = await preview(
    basic +
      ",stock,initialStock\na,b,1e3,true,,\na,b,1.333,false,,\na,b,-1,false,,\na,b,10,no,,\na,b,2,true,2147483648,\na,b,2,false,,4\na,b,3,false\na,b,3,true,-1,",
  );
  assert.equal(invalid.issues.length, 8);
  assert.equal(invalid.preview, null);
});

test("preview is read-only and import atomically creates translated variants, stock history and untracked items", async () => {
  const csv =
    "\uFEFF" +
    header +
    "\r\n" +
    item +
    "\r\n\r\n" +
    category +
    ",Runner,45,false," +
    prefix +
    "-B,," +
    prefix +
    ",39,Blue,0,8,true,\r\n" +
    prefix +
    " Food,လက်ဖက်ရည်,2,true,,,,,,,,,";
  const missing = await preview(csv, false);
  assert.equal(missing.preview, null);
  assert.deepEqual(
    missing.issues.map((row: any) => row.line),
    [2, 5, 6],
  );
  const data = await preview(csv);
  assert.deepEqual(data.issues, []);
  assert.equal(data.total, 3);
  assert.equal(data.newCategories.length, 2);
  assert.equal(data.rows[0].name, "Runner · Blue / 38");
  assert.equal(data.rows[0].barcode, barcode.toUpperCase());
  assert.equal(data.rows[1].isAvailable, false);
  assert.equal(data.rows[2].stock, null);
  assert.equal(await prisma.category.count({ where: { nameEn: category } }), 0);
  const body = { ...input(csv, true), preview: data.preview };
  assert.equal((await api("/import", body, other)).status, 409);
  assert.equal((await api("/import", { ...body, csv: csv.replace("49.75", "99") })).status, 409);
  assert.equal((await api("/import", { ...body, createCategories: false })).status, 409);
  assert.equal(
    (await api("/import", { ...body, preview: { ...data.preview, expiresAt: 1 } })).status,
    409,
  );
  const results = await Promise.all([api("/import", body), api("/import", body)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  for (const r of results)
    assert.deepEqual(r.data.summary, { items: 3, tracked: 2, categories: 2 });
  assert.equal((await api("/import", body)).data.duplicate, true);
  const rows = await prisma.menuItem.findMany({
    where: { category: { nameEn: { startsWith: prefix } } },
    include: { stockMovements: true },
  });
  assert.equal(rows.length, 3);
  const shoe = rows.find((row) => row.sku === data.rows[0].sku)!;
  assert.equal(shoe.descriptionEn, 'Soft, "wide"\nfit');
  assert.equal(shoe.nameMy, shoe.nameEn);
  assert.equal(shoe.stock, 3);
  assert.equal(shoe.initialStock, 9);
  assert.equal(shoe.sendToKitchen, false);
  assert.equal(shoe.stockMovements.length, 1);
  assert.equal(shoe.stockMovements[0]!.after, 3);
  assert.equal(shoe.stockMovements[0]!.reference, data.preview.id);
  assert.equal(shoe.stockMovements[0]!.actorId, actorId);
  const food = rows.find((row) => row.sendToKitchen)!;
  assert.equal(food.stock, null);
  assert.equal(food.stockMovements.length, 0);
  assert.equal(food.nameEn, "လက်ဖက်ရည်");
  assert.equal(
    await prisma.auditEvent.count({ where: { entityId: data.preview.id, action: "IMPORTED" } }),
    1,
  );
  assert.equal((await preview(csv)).issues.length, 3);
});

test("duplicate variants, cross-field scan collisions and inactive categories block the entire batch", async () => {
  const part = prefix + "-group";
  const existingCode = part + "-existing";
  const existingScan = "000" + existingCode;
  const existingCsv =
    basic +
    ",sku,barcode,productCode,variantSize,variantColor,stock\n" +
    category +
    ",Existing,9,false," +
    existingCode +
    "," +
    existingScan +
    "," +
    existingCode +
    ",38,Blue,1";
  const existing = await preview(existingCsv);
  assert.equal(
    (await api("/import", { ...input(existingCsv, true), preview: existing.preview })).status,
    201,
  );
  const csv =
    header +
    "\n" +
    [
      [
        category,
        "One",
        "9",
        "false",
        part + "1",
        "000" + part,
        part,
        "M",
        "Black",
        "5",
        "",
        "",
        "",
      ],
      [category, "Two", "9", "false", "000" + part, "", part, "m", "BLACK", "1", "", "", ""],
      [category, "Three", "9", "true", existingScan, "", "", "", "", "", "", "", ""],
      [category, "Four", "9", "false", "", "", part, "s", "", "", "", "", ""],
      [category, "Five", "9", "false", part + "5", "", existingCode, "38", "blue", "1", "", "", ""],
    ]
      .map((r) => r.join(","))
      .join("\n");
  const data = await preview(csv);
  assert.equal(data.issues.length, 5);
  assert.equal(data.preview, null);
  assert.match(data.issues[0].errors.join(" "), /Duplicate variant/);
  assert.match(data.issues[1].errors.join(" "), /Duplicate SKU/);
  assert.equal((await api("/import", input(csv, true))).status, 400);
  const inactive = prefix + " inactive";
  await prisma.category.create({
    data: { nameEn: inactive, nameMy: inactive, nameTh: inactive, isActive: false },
  });
  assert.match(
    (await preview(basic + "\n" + inactive + ",Item,1,true")).issues[0].errors[0],
    /inactive/,
  );
  assert.equal(await prisma.menuItem.count({ where: { sku: part.toUpperCase() + "1" } }), 0);
});

test("two administrators racing with separate previews cannot double import or leave partial categories", async () => {
  const csv =
    basic +
    ",sku\n" +
    category +
    ",New,5,false," +
    prefix +
    "-RACE\n" +
    prefix +
    " New,Extra,2,true,";
  const payload = input(csv, true);
  const first = await api("/preview", payload),
    second = await api("/preview", payload, other);
  const results = await Promise.all([
    api("/import", { ...payload, preview: first.data.preview }),
    api("/import", { ...payload, preview: second.data.preview }, other),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await prisma.category.count({ where: { nameEn: prefix + " New" } }), 1);
  const pending = input(
    basic + "\n" + prefix + " Pending,Pending,10,true\n" + category + ",Newer,12,false",
    true,
  );
  const ready = await api("/preview", pending);
  await prisma.category.updateMany({ where: { nameEn: category }, data: { isActive: false } });
  assert.equal((await api("/import", { ...pending, preview: ready.data.preview })).status, 409);
  assert.equal(await prisma.category.count({ where: { nameEn: prefix + " Pending" } }), 0);
});

test("an uncoded name cannot collide with another row in either order", async () => {
  const name = prefix + " Mugs";
  const coded = name + ",Sample,5,false," + prefix + "-MUG";
  const uncoded = name + ",SAMPLE,6,false,";
  for (const rows of [
    [coded, uncoded],
    [uncoded, coded],
    [uncoded, uncoded],
  ]) {
    const plan = await preview(basic + ",sku\n" + rows.join("\n"));
    assert.equal(plan.issues.length, 2);
    assert.equal(plan.preview, null);
    assert.match(plan.issues[0].errors[0], /Duplicate uncoded name/);
  }
  assert.equal((await preview(basic + ",sku\n" + coded + "\n" + coded + "2")).issues.length, 0);
});

test("the maximum batch writes every opening movement and a single category", async () => {
  const name = prefix + " Bulk";
  const { maxRows } = (await api("")).data;
  const csv =
    basic +
    ",sku,stock\n" +
    Array.from({ length: maxRows }, (_, i) =>
      [name, "Unit " + i, 1, false, prefix + "-bulk-" + i, i].join(","),
    ).join("\n");
  const plan = await preview(csv);
  assert.deepEqual(plan.issues, []);
  const saved = await api("/import", { ...input(csv, true), preview: plan.preview });
  assert.equal(saved.status, 201, saved.message);
  assert.deepEqual(saved.data.summary, { items: maxRows, tracked: maxRows, categories: 1 });
  assert.equal(
    await prisma.productMovement.count({ where: { reference: plan.preview.id } }),
    maxRows,
  );
});
