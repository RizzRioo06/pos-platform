import { Client } from "pg";
import { readFile, lstat } from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env";
import { DEMO_LOCK, DEMO_OWNER, assertDemoTarget } from "./target";
import { workspaceActive, readWorkspaceLease } from "./workspaceLease";
import { getDemoGeneration, setDemoGeneration } from "./generation";
import { PUBLIC_DEMO_ACCOUNTS } from "./credentials";

export async function startDemoRuntime() {
  if (!env.DEMO_MODE) return async () => {};
  const { database } = assertDemoTarget(env);
  if (!workspaceActive()) throw new Error("Visitor workspace lease is unavailable or expired.");
  const client = new Client({ connectionString: env.DATABASE_URL });
  client.on("error", () => {
    console.error("Demo database connection lost; stopping to protect reset boundaries.");
    process.exit(1);
  });
  try {
    await client.connect();
    const lock = await client.query("SELECT pg_try_advisory_lock_shared($1) AS locked", [
      DEMO_LOCK,
    ]);
    if (!lock.rows[0]?.locked)
      throw new Error("Demo reset is in progress. Start the demo API after it finishes.");
    const state = await client.query(
      'SELECT "owner", "generation" FROM "DemoState" WHERE id = $1',
      ["workspace"],
    );
    if (state.rows[0]?.owner !== DEMO_OWNER)
      throw new Error("Demo database is not seeded. Run npm run demo:seed first.");
    const markerPath = path.join(env.UPLOAD_DIR, ".demo-owner.json");
    if (
      (await lstat(env.UPLOAD_DIR)).isSymbolicLink() ||
      (await lstat(markerPath)).isSymbolicLink()
    )
      throw new Error("Demo uploads must not be symbolic links.");
    const marker = JSON.parse(await readFile(markerPath, "utf8"));
    if (
      marker.owner !== DEMO_OWNER ||
      marker.database !== database ||
      marker.generation !== state.rows[0].generation
    )
      throw new Error(
        "Demo upload ownership/generation does not match its database. Review recovery backups before reset.",
      );
    setDemoGeneration(state.rows[0].generation);
    return async () => {
      setDemoGeneration(null);
      await client.end();
    };
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
}

export function publicRuntimeInfo() {
  if (!env.DEMO_MODE) return { demoMode: false };
  return {
    demoMode: true,
    ...(env.stripe ? { stripeSandbox: true } : {}),
    deploymentId: env.DEPLOYMENT_ID,
    generation: getDemoGeneration(),
    notice:
      "Demo: temporary fictional data. Cash and PromptPay confirmations are simulated. Use fictional details only.",
    accounts: PUBLIC_DEMO_ACCOUNTS,
    ...(env.DEMO_WORKSPACE_ID ? { workspace: readWorkspaceLease() } : {}),
  };
}
