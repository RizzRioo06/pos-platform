import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { lstat, mkdir, copyFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DATABASE, APP_ROLE, OWNER_ROLE } from "./config.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const backend = path.join(root, "backend_pos");
const require = createRequire(path.join(backend, "package.json"));
const { Client, Pool } = require("pg");
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");
const { DEMO_OWNER } = require(path.join(backend, "dist/src/demo/target.js"));
const { readDeployment } = require(path.join(backend, "dist/src/config/deployment.js"));
const { seedDemo } = require(path.join(backend, "dist/prisma/demo/seed.js"));
const BOOT_LOCK = 1950448127;

export async function prepareRenderDemo(config) {
  const application = readDeployment(config.apiEnv);
  const owner = new Client({ connectionString: config.ownerUrl, connectionTimeoutMillis: 5000 });
  let pool, prisma;
  try {
    await owner.connect();
    const identity = (
      await owner.query("SELECT current_database() AS database, current_user AS role")
    ).rows[0];
    if (identity.database !== DATABASE || identity.role !== OWNER_ROLE)
      throw new Error("Unexpected Render database identity.");
    const lock = (await owner.query("SELECT pg_try_advisory_lock($1) AS locked", [BOOT_LOCK]))
      .rows[0];
    if (!lock.locked)
      throw new Error("Another Render demo startup is already active. Retry this deployment.");
    const stateTable = (await owner.query("SELECT to_regclass('public.\"DemoState\"') AS name"))
      .rows[0].name;
    if (stateTable) {
      const state = (await owner.query('SELECT owner FROM "DemoState" WHERE id=$1', ["workspace"]))
        .rows[0];
      if (state && state.owner !== DEMO_OWNER) throw new Error("Render demo ownership mismatch.");
    } else {
      const tables = (
        await owner.query(
          "SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'",
        )
      ).rows[0].count;
      if (tables) throw new Error("Refusing a nonempty database without demo ownership.");
    }
    const migration = spawnSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        cwd: backend,
        env: { ...process.env, NODE_ENV: "production", DATABASE_URL: config.ownerUrl },
        encoding: "utf8",
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    if (migration.status !== 0)
      throw new Error("Render demo migration failed; details withheld to protect credentials.");
    console.log("Render startup: migrations applied to the reserved demo database.");
    const existing = (
      await owner.query(
        "SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname=$1",
        [APP_ROLE],
      )
    ).rows[0];
    if (!existing) {
      // appPassword is a validated server-derived hexadecimal value, never user SQL.
      if (!/^[a-f0-9]{64}$/.test(config.appPassword))
        throw new Error("Invalid application credential.");
      await owner.query(
        `CREATE ROLE ${APP_ROLE} LOGIN PASSWORD '${config.appPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
      );
    } else if (
      existing.rolsuper ||
      existing.rolcreatedb ||
      existing.rolcreaterole ||
      existing.rolreplication ||
      existing.rolbypassrls ||
      !existing.rolcanlogin
    ) {
      throw new Error("Existing demo role has unexpected privileges.");
    }
    await owner.query(`GRANT CONNECT ON DATABASE ${DATABASE} TO ${APP_ROLE}`);
    await owner.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
    await owner.query(`GRANT USAGE ON SCHEMA public TO ${APP_ROLE}`);
    await owner.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES ON ALL TABLES IN SCHEMA public TO ${APP_ROLE}`,
    );
    await owner.query(
      `GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE}`,
    );
    await owner.query(`REVOKE ALL ON TABLE "_prisma_migrations" FROM ${APP_ROLE}`);
    console.log("Render startup: restricted application role configured.");
    pool = new Pool({ connectionString: config.appUrl, max: 2, connectionTimeoutMillis: 5000 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    const state = await prisma.demoState.findUnique({ where: { id: "workspace" } });
    if (state && state.owner !== DEMO_OWNER) throw new Error("Unexpected demo owner.");
    const uploads = application.UPLOAD_DIR;
    const exists = await lstat(uploads).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (exists?.isSymbolicLink()) throw new Error("Demo uploads cannot be a symbolic link.");
    if (state && !exists) {
      // A fresh ephemeral instance can recover only fictional fixture files. Custom uploads are lost.
      const parent = await lstat(path.dirname(uploads));
      if (parent.isSymbolicLink()) throw new Error("Unexpected uploads parent.");
      await mkdir(uploads);
      await mkdir(path.join(uploads, "menu/demo"), { recursive: true });
      const fixture = require(path.join(backend, "dist/prisma/demo/catalogue.json"));
      for (const menu of fixture.menuItems)
        if (menu.image)
          await copyFile(
            path.join(backend, "dist/prisma/demo/assets", path.basename(menu.image)),
            path.join(uploads, "menu/demo", path.basename(menu.image)),
          );
      await writeFile(
        path.join(uploads, ".demo-owner.json"),
        JSON.stringify({ owner: DEMO_OWNER, database: DATABASE, generation: state.generation }),
        { flag: "wx", mode: 0o600 },
      );
    }
    if (!state) {
      // Initial seeding retains the existing exclusive-lock and empty-database checks.
      console.log("Render startup: initializing fictional fixtures in an empty demo database.");
      const result = await seedDemo(prisma, application);
      if (!result.alreadySeeded)
        await prisma.shopSettings.update({
          where: { id: "shop" },
          data: { kitchenMode: "SCREEN" },
        });
    } else {
      const { readFile } = await import("node:fs/promises");
      const markerPath = path.join(uploads, ".demo-owner.json");
      if ((await lstat(markerPath)).isSymbolicLink()) throw new Error("Unexpected upload marker.");
      const marker = JSON.parse(await readFile(markerPath, "utf8"));
      if (
        marker.owner !== DEMO_OWNER ||
        marker.database !== DATABASE ||
        marker.generation !== state.generation
      )
        throw new Error("Demo upload generation mismatch.");
    }
    console.log("Reserved Render demo database and fictional fixture ownership verified.");
  } finally {
    await prisma?.$disconnect();
    await pool?.end();
    await owner.end().catch(() => {});
  }
}
