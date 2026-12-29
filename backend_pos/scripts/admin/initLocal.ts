import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@prisma/client";
import bcrypt from "bcrypt";
import { parse } from "dotenv";
import { loginSchema } from "../../src/validators/auth.validator";

// Only the two files produced by setup:local may select the target. Never
// inherit a shell DATABASE_URL, load a demo file or accept a URL override.
export function readInitialAdmin(backend: string, compose: string) {
  const local = parse(backend);
  const db = parse(compose);
  const password = db.POSTGRES_PASSWORD;
  if (
    local.NODE_ENV !== "development" ||
    local.DEPLOYMENT_ID !== "pos-platform-local" ||
    db.DEPLOYMENT_ID !== local.DEPLOYMENT_ID ||
    db.POSTGRES_USER !== "pos_local" ||
    db.POSTGRES_DB !== "pos_local" ||
    db.POSTGRES_PORT !== "55432" ||
    !password ||
    !/^[0-9a-f]{64}$/.test(password) ||
    local.DATABASE_URL !== `postgresql://pos_local:${password}@127.0.0.1:55432/pos_local`
  ) {
    throw new Error("Expected matching local development settings from setup:local.");
  }
  const account = loginSchema.safeParse({
    email: local.ADMIN_EMAIL?.trim().toLowerCase(),
    password: local.ADMIN_PASSWORD,
  });
  if (!account.success || Buffer.byteLength(account.data.password) > 72)
    throw new Error("Check ADMIN_EMAIL and ADMIN_PASSWORD in the local API configuration.");
  return { databaseUrl: local.DATABASE_URL, account: account.data };
}

export async function createInitialAdmin(
  tx: Prisma.TransactionClient,
  email: string,
  passwordHash: string,
) {
  // Serialize concurrent first runs even when the supplied email differs.
  await tx.$executeRaw`LOCK TABLE "User" IN SHARE ROW EXCLUSIVE MODE`;
  if (await tx.user.findFirst({ select: { id: true } })) return false;
  await tx.user.create({
    data: { name: "Admin", role: "ADMIN", email, password: passwordHash },
    select: { id: true },
  });
  return true;
}

async function main() {
  const { databaseUrl, account } = readInitialAdmin(
    readFileSync(resolve(__dirname, "../../.env"), "utf8"),
    readFileSync(resolve(__dirname, "../../../.env.local"), "utf8"),
  );
  const hash = await bcrypt.hash(account.password, 10);
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  try {
    const created = await client.$transaction((tx) => createInitialAdmin(tx, account.email, hash));
    console.log(
      created
        ? "Created the first local administrator. Read the login privately in backend_pos/.env."
        : "Staff accounts already exist. No account was created or changed.",
    );
  } finally {
    await client.$disconnect();
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error(
      "Could not confirm administrator setup. Check the matching local configuration files, database and migrations. You can safely retry.",
    );
    process.exitCode = 1;
  });
}
