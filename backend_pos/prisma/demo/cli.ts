import { sampleCatalog } from "./samples";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { env } from "../../src/config/env";
import { assertDemoTarget } from "../../src/demo/target";
import { seedDemo } from "./seed";

async function main() {
  assertDemoTarget(env);
  const action = process.argv[2];
  if (!["seed", "reset"].includes(action || "")) throw new Error("Choose seed or reset.");
  const flags = process.argv.slice(3).filter((value) => !value.startsWith("--confirm="));
  const catalog =
    flags.length === 1 && flags[0]?.startsWith("--catalog=")
      ? sampleCatalog.safeParse(flags[0].slice(10))
      : null;
  if (flags.length && !catalog?.success)
    throw new Error("Choose --catalog=cafe, --catalog=shop or --catalog=retail.");
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    const confirm = process.argv
      .find((arg) => arg.startsWith("--confirm="))
      ?.slice("--confirm=".length);
    const result = await seedDemo(prisma, env, action === "reset", confirm, catalog?.data);
    console.log(
      result.alreadySeeded
        ? "Demo already seeded; edits preserved. Use the guarded reset command to restore fixtures."
        : "Demo fixtures restored in the dedicated local demo database.",
    );
    console.log(JSON.stringify(result));
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}
void main().catch((error) => {
  const code =
    typeof error?.code === "string" && /^[A-Z0-9_]{1,20}$/.test(error.code)
      ? error.code
      : "UNKNOWN";
  // Guard messages are controlled strings. Never print a Prisma invocation or connection details.
  console.error(
    error instanceof Error &&
      /^(Refusing |Stop the demo API|Demo (uploads|upload|ownership)|Reset requires|Choose )/.test(
        error.message,
      )
      ? error.message
      : `Demo command failed (${code}); verify the isolated database and migrations. Details withheld.`,
  );
  process.exitCode = 1;
});
