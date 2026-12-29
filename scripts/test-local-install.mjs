// Exercise the actual first-install commands without using any operator files,
// published ports or persistent volumes. Only the image build needs package access.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { verifyMigrations } from "../backend_pos/prisma/verify-migrations.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
verifyMigrations();
const docker = (...args) =>
  execFileSync("docker", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
const [context] = JSON.parse(docker("context", "inspect"));
if (
  !context?.Endpoints?.docker?.Host?.startsWith("unix://") ||
  (process.env.DOCKER_HOST && !process.env.DOCKER_HOST.startsWith("unix://")) ||
  process.env.BUILDX_BUILDER ||
  process.env.BUILDKIT_HOST
)
  throw Error("Use a local Docker socket and the default builder for the installation test.");

docker("image", "inspect", "postgres:16-alpine", "--format", "{{.Id}}");
const image = docker(
  "build",
  "--builder",
  "default",
  "--quiet",
  "--target",
  "build",
  "backend_pos",
);
assert.match(image, /^sha256:[a-f0-9]{64}$/);
const dir = mkdtempSync(join(tmpdir(), "pos-install-"));
let database;
try {
  for (const name of [
    "package.json",
    "scripts/local-config.mjs",
    "scripts/migrate-local.mjs",
    "scripts/tests/installed-shop.mjs",
    "backend_pos/scripts/admin/initLocal.ts",
  ]) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    copyFileSync(join(root, name), join(dir, name));
  }
  const setup = () =>
    spawnSync(process.execPath, ["scripts/local-config.mjs"], { cwd: dir, encoding: "utf8" });
  assert.equal(setup().status, 0, "New setup failed");
  const paths = [
    ".env.local",
    ".env.test.local",
    "backend_pos/.env",
    "backend_pos/.env.test",
    "frontend_pos/.env.local",
  ];
  const contents = paths.map((path) => readFileSync(join(dir, path), "utf8"));
  const [db, testDb, api, test, web] = contents.map(parseEnv);
  const retry = setup();
  assert.equal(retry.status, 1);
  assert.match(retry.stderr, /Refusing to overwrite/);
  paths.forEach((path, i) => {
    const file = join(dir, path);
    assert.ok(readFileSync(file, "utf8") === contents[i], "Setup overwrote configuration");
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o077, 0);
  });
  assert.equal(api.NODE_ENV, "development");
  assert.equal(test.NODE_ENV, "test");
  assert.equal(api.HOST, "127.0.0.1");
  assert.equal(api.SEED_DEMO_OPERATIONAL_DATA, "false");
  assert.equal(api.REDIS_URL, "");
  assert.equal(test.REDIS_URL, "");
  assert.notEqual(api.DEPLOYMENT_ID, test.DEPLOYMENT_ID);
  assert.notEqual(api.UPLOAD_DIR, test.UPLOAD_DIR);
  assert.ok(
    api.DATABASE_URL === `postgresql://pos_local:${db.POSTGRES_PASSWORD}@127.0.0.1:55432/pos_local`,
  );
  assert.ok(
    test.DATABASE_URL ===
      `postgresql://pos_test:${testDb.POSTGRES_PASSWORD}@127.0.0.1:55433/pos_platform_test`,
  );
  const secrets = [
    db.POSTGRES_PASSWORD,
    testDb.POSTGRES_PASSWORD,
    api.JWT_SECRET,
    test.JWT_SECRET,
    api.ADMIN_PASSWORD,
    api.WAITER_PASSWORD,
  ];
  assert.ok(secrets.every((value) => /^[a-f0-9]{64}$/.test(value) && !contents[4].includes(value)));
  assert.equal(new Set(secrets).size, secrets.length);
  assert.ok(Object.keys(web).every((key) => key.startsWith("VITE_")));
  assert.equal(web.VITE_DEPLOYMENT_ID, api.DEPLOYMENT_ID);
  assert.equal(web.VITE_CUSTOMER_BASE_URL, api.QR_BASE_URL);
  assert.equal(web.VITE_API_BASE_URL, `http://${api.HOST}:${api.PORT}`);
  assert.equal(web.VITE_SOCKET_URL, web.VITE_API_BASE_URL);
  console.log("PASS: private, separate local/test configuration and safe setup retry.");

  // Only the two test containers can see this loopback interface. The database
  // deliberately uses the exact name and port required by the local initializer.
  const pg = join(dir, "postgres.env");
  writeFileSync(
    pg,
    `POSTGRES_USER=pos_local\nPOSTGRES_DB=pos_local\nPOSTGRES_PASSWORD=${db.POSTGRES_PASSWORD}\n`,
    { mode: 0o600 },
  );
  database = docker(
    "run",
    "--rm",
    "-d",
    "--pull=never",
    "--network",
    "none",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "--env-file",
    pg,
    "postgres:16-alpine",
    "-p",
    "55432",
    "-c",
    "listen_addresses=127.0.0.1",
  );
  assert.match(database, /^[a-f0-9]{64}$/);
  docker(
    "exec",
    database,
    "sh",
    "-ec",
    `
    for i in $(seq 1 60); do
      pg_isready -h 127.0.0.1 -p 55432 -U pos_local -d pos_local && exit 0
      sleep 1
    done
    exit 1`,
  );
  execFileSync(
    "docker",
    [
      "run",
      "--rm",
      "--pull=never",
      "--network",
      "container:" + database,
      "--mount",
      "type=bind,src=" + dir + ",dst=/fixture,readonly",
      "--entrypoint",
      "sh",
      image,
      "-ec",
      `
      cp -R /fixture /tmp/shop
      cd /tmp/shop
      cp -R /app/. backend_pos/
      export CHECKPOINT_DISABLE=1 npm_config_offline=true
      npm run db:migrate:local
      npm run setup:admin:local
      npm run db:migrate:local
      npm run setup:admin:local
      node --input-type=module -e 'import { verifyInstalledShop } from "./scripts/tests/installed-shop.mjs"; await verifyInstalledShop()'
    `,
    ],
    { stdio: "inherit", timeout: 180_000 },
  );
  const query = (sql) =>
    docker(
      "exec",
      database,
      "psql",
      "-XAt",
      "-U",
      "pos_local",
      "-d",
      "pos_local",
      "-p",
      "55432",
      "-c",
      sql,
    );
  assert.equal(query('SELECT count(*) FROM "User"'), "1");
  const { migrations } = JSON.parse(
    readFileSync(join(root, "backend_pos/prisma/migration-manifest.json"), "utf8"),
  );
  const applied = query(`SELECT migration_name, checksum FROM "_prisma_migrations"
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`);
  assert.deepEqual(
    applied.split("\n").sort(),
    Object.entries(migrations)
      .map(([name, hash]) => name + "|" + hash)
      .sort(),
  );
  console.log(
    `PASS: ${Object.keys(migrations).length} matching migration checksums and one staff account after repeating initialization.`,
  );
} finally {
  try {
    if (database) docker("stop", database);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
