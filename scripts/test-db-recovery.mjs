// Exercise a real PostgreSQL dump/restore using only the dedicated test schema.
// No host files or networks are mounted in the disposable database container.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
function docker(args, input) {
  const result = spawnSync("docker", args, {
    cwd: root,
    input,
    maxBuffer: 32 * 1024 * 1024,
    timeout: 120_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error("Local recovery check failed. " + result.stderr.toString().slice(-800));
  return result.stdout;
}
if (process.env.DOCKER_HOST && !process.env.DOCKER_HOST.startsWith("unix://"))
  throw new Error("This check requires local Docker.");
const context = JSON.parse(docker(["context", "inspect"]).toString());
if (context.length !== 1 || !context[0].Endpoints?.docker?.Host?.startsWith("unix://"))
  throw new Error("Select a local Docker context.");

// Replay the product SQL in a separate empty database. Exercise the one-time
// legacy mapping before the new workflow preferences exist.
const migrationRoot = join(root, "backend_pos/prisma/migrations");
const workflow = "20261229000200_workflow_preferences";
const suggestions = "20261229000300_ordering_suggestions";
const names = readdirSync(migrationRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
if (!names.includes(workflow)) throw Error("Workflow migration missing");
if (!names.includes(suggestions)) throw Error("Ordering suggestions migration missing");
const migrations = names.map((name) => ({
  name,
  migration: readFileSync(join(migrationRoot, name, "migration.sql"), "utf8"),
}));
const cleanSql = migrations.map(({ migration }) => migration).join("\n") + `
  DO $$
  BEGIN
    IF (SELECT count(*) FROM "ShopSettings") <> 1
      OR NOT EXISTS(SELECT FROM "ShopSettings" WHERE id='shop' AND name='Your shop'
        AND "storefrontPreset"='SHOP' AND "orderingVersion"=0 AND "previousOrdering" IS NULL
        AND "defaultOrderType" IS NULL AND "automaticKitchen" AND "tableOrdering"
        AND "acceptCash" AND "acceptPromptPay" AND NOT "stockedProductDefault")
      OR EXISTS(SELECT FROM "User") OR EXISTS(SELECT FROM "Order")
      OR EXISTS(SELECT FROM "Table") OR EXISTS(SELECT FROM "MenuItem")
      OR EXISTS(SELECT FROM "Category")
    THEN RAISE EXCEPTION 'Clean installation has unexpected settings or records'; END IF;
  END $$;
`;
const upgradeSql = migrations
  .map(({ name, migration }) => {
    if (name === suggestions) return `
      UPDATE "ShopSettings" SET "acceptPromptPay"=false, "opensAt"='20:00', "closesAt"='02:00' WHERE id='shop';
      ${migration}
      DO $$
      BEGIN
        IF NOT EXISTS(SELECT FROM "ShopSettings" WHERE id='shop'
          AND "orderingVersion"=3 AND "defaultBoxFee"=7.50 AND "previousOrdering" IS NULL
          AND NOT "stockedProductDefault" AND "automaticKitchen" AND "tableOrdering"
          AND "acceptCash" AND NOT "acceptPromptPay" AND "opensAt"='20:00' AND "closesAt"='02:00')
        THEN RAISE EXCEPTION 'Workflow suggestion defaults changed the existing shop'; END IF;
      END $$;
    `;
    if (name !== workflow) return migration;
    return `
    -- Check the actual row left by a clean install before simulating a configured shop.
    DO $$
    BEGIN
      IF NOT EXISTS(SELECT FROM "ShopSettings" WHERE id='shop' AND name='Your shop'
        AND "storefrontPreset"='SHOP' AND "orderingVersion"=0 AND "defaultOrderType" IS NULL)
      THEN RAISE EXCEPTION 'Unexpected initial shop profile'; END IF;
    END $$;
    UPDATE "ShopSettings" SET name='Test shop', "orderingVersion"=3, "defaultBoxFee"=7.50 WHERE id='shop';
    INSERT INTO "Order" (id,"orderNumber","orderType",subtotal,"grandTotal","updatedAt")
      VALUES ('00000000-0000-4000-8000-000000000001','TEST','DINE_IN',50,50,now());
    INSERT INTO "Table" (id,name,"updatedAt") VALUES
      ('00000000-0000-4000-8000-000000000002',' Delivery ',now()),
      ('00000000-0000-4000-8000-000000000003','Garden',now());
    INSERT INTO "Category" (id,"nameEn","nameMy","nameTh","updatedAt") VALUES
      ('00000000-0000-4000-8000-000000000004','Special Menu','Test','Test',now()),
      ('00000000-0000-4000-8000-000000000005','Specials','Test','Test',now());
    INSERT INTO "MenuItem" (id,"categoryId","nameEn","nameMy","nameTh",price,"sendToKitchen","updatedAt") VALUES
      ('00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000004','Soup','Test','Test',50,true,now()),
      ('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000005','Watch','Test','Test',50,false,now());
    ${migration}
    DO $$
    BEGIN
      IF NOT EXISTS(SELECT FROM "ShopSettings" WHERE name='Test shop' AND "orderingVersion"=3
         AND "defaultBoxFee"=7.50 AND "automaticKitchen"
         AND "printReceiptByDefault" AND "acceptCash" AND "acceptPromptPay" AND "tableOrdering")
        OR NOT EXISTS(SELECT FROM "Order" WHERE "orderNumber"='TEST' AND "automaticKitchen" AND "grandTotal"=50)
        OR NOT EXISTS(SELECT FROM "Table" WHERE name=' Delivery ' AND "deliveryLink")
        OR NOT EXISTS(SELECT FROM "Table" WHERE name='Garden' AND NOT "deliveryLink")
        OR NOT EXISTS(SELECT FROM "Category" WHERE "nameEn"='Special Menu' AND "scheduledOnly")
        OR NOT EXISTS(SELECT FROM "Category" WHERE "nameEn"='Specials' AND NOT "scheduledOnly")
      THEN RAISE EXCEPTION 'Legacy workflow mapping failed'; END IF;
    END $$;
  `;
  })
  .join("\n");
const isolated = [
  "run",
  "--rm",
  "--network",
  "none",
  "--pull=never",
  "-i",
  "--user",
  "postgres",
  "--entrypoint",
  "sh",
  "postgres:16-alpine",
  "-euc",
];
docker(
  [
    ...isolated,
    `
  work=$(mktemp -d)
  export PGHOST="$work"
  cat > "$work/migrations.sql"
  initdb --auth-local=peer --auth-host=reject --no-locale -E UTF8 -D "$work/data" >/dev/null
  pg_ctl -D "$work/data" -l "$work/server.log" -o "-k $work -h ''" -w start >/dev/null
  createdb pos_clean_test
  createdb pos_upgrade_test
  psql -X -v ON_ERROR_STOP=1 -d pos_clean_test -f "$work/migrations.sql" >/dev/null
  pg_ctl -D "$work/data" -w stop >/dev/null
`,
  ],
  `${cleanSql}\n\\connect pos_upgrade_test\n${upgradeSql}`,
);
console.log(`PASS: ${names.length} migrations created an empty catalog and neutral shop settings.`);
console.log(`PASS: ${names.length} migrations replayed with synthetic legacy shop records.`);

const schema = docker([
  "compose",
  "--env-file",
  ".env.test.local",
  "-f",
  "compose.test.yml",
  "exec",
  "-T",
  "db",
  "sh",
  "-euc",
  `
    test "$POSTGRES_DB" = pos_platform_test
    pg_dump -U "$POSTGRES_USER" -d pos_platform_test --schema-only --format=custom --no-owner --no-acl
  `,
]);
if (schema.subarray(0, 5).toString() !== "PGDMP")
  throw new Error("Expected a PostgreSQL schema archive.");
const drill = `
  work=$(mktemp -d)
  export PGHOST="$work"
  cat > "$work/schema.dump"
  initdb --auth-local=peer --auth-host=reject --no-locale -E UTF8 -D "$work/data" >/dev/null
  pg_ctl -D "$work/data" -l "$work/server.log" -o "-k $work -h ''" -w start >/dev/null
  createdb pos_source_test
  createdb pos_recovery_test
  pg_restore --exit-on-error --no-owner --no-acl -d pos_source_test "$work/schema.dump"
  psql -X -v ON_ERROR_STOP=1 -d pos_source_test >/dev/null <<'SQL'
    INSERT INTO "Order" (id,"orderNumber","orderType",subtotal,"grandTotal","updatedAt")
      VALUES ('00000000-0000-4000-8000-000000000001','RECOVERY-TEST','TAKEAWAY',40,40,now());
    INSERT INTO "OrderItem" (id,"orderId",quantity,"unitPrice","lineTotal","updatedAt")
      VALUES ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',2,20,40,now());
    INSERT INTO "CostSnapshot" ("orderItemId","totalCost",basis)
      VALUES ('00000000-0000-4000-8000-000000000002',12.375,'RECIPE');
SQL
  pg_dump --format=custom --no-acl --no-owner -d pos_source_test -f "$work/backup.dump"
  pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d pos_recovery_test "$work/backup.dump"
  psql -X -v ON_ERROR_STOP=1 -d pos_recovery_test >/dev/null <<'SQL'
    DO $$
    BEGIN
      IF (SELECT count(*) FROM "Order" o
        JOIN "OrderItem" i ON i."orderId"=o.id JOIN "CostSnapshot" c ON c."orderItemId"=i.id
        WHERE o."orderNumber"='RECOVERY-TEST' AND i.quantity=2 AND i."lineTotal"=40
        AND c.basis='RECIPE' AND c."totalCost"=12.375) <> 1 THEN
        RAISE EXCEPTION 'Order or cost did not survive recovery';
      END IF;
      BEGIN
        INSERT INTO "CostSnapshot" (basis) VALUES ('RECIPE');
        RAISE EXCEPTION 'Recovered source constraint missing';
      EXCEPTION WHEN check_violation THEN NULL;
      END;
      DELETE FROM "Order" WHERE "orderNumber"='RECOVERY-TEST';
      IF EXISTS (SELECT FROM "CostSnapshot") THEN RAISE EXCEPTION 'Cascade missing'; END IF;
    END $$;
SQL
  pg_ctl -D "$work/data" -w stop >/dev/null
`;
docker([...isolated, drill], schema);
console.log(
  "PASS: isolated PostgreSQL restore preserved the synthetic order, exact cost, source constraint and cascade.",
);
