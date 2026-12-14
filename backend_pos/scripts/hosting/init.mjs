import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { readDeployment } = require("../../dist/src/config/deployment.js");
const { assertDemoTarget } = require("../../dist/src/demo/target.js");
try {
  const config = readDeployment(process.env);
  assertDemoTarget(config);
  if (!config.DEMO_HOSTED) throw new Error("Hosted demo configuration required.");
  const action = process.argv[2] || "init";
  if (!["init", "reset"].includes(action)) throw new Error("Unknown action.");
  if (action === "init") {
    const migration = new URL(process.env.MIGRATION_DATABASE_URL || "");
    if (
      migration.protocol !== "postgresql:" ||
      migration.hostname !== "demo-db" ||
      migration.port !== "5432" ||
      migration.pathname !== "/pos_platform_hosted_demo" ||
      migration.username !== "pos_demo_owner" ||
      !/^[a-f0-9]{64}$/.test(migration.password) ||
      migration.search ||
      migration.hash
    )
      throw new Error("Invalid migration target.");
    const result = spawnSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        env: { ...process.env, DATABASE_URL: migration.href },
        stdio: "inherit",
      },
    );
    if (result.status !== 0) throw new Error("Migration failed.");
  }
  const result = spawnSync(
    process.execPath,
    ["dist/prisma/demo/cli.js", action === "init" ? "seed" : "reset", ...process.argv.slice(3)],
    {
      env: process.env,
      stdio: "inherit",
    },
  );
  if (result.status !== 0) throw new Error("Fixture operation failed.");
} catch {
  console.error(
    "Hosted demo maintenance failed. Verify dedicated configuration, ownership and stopped API; details withheld.",
  );
  process.exitCode = 1;
}
