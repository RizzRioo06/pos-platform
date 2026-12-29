// This file travels with prisma/ in backend builds. No Git, environment or DB access.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

function fail(message) {
  throw new Error("Migration check failed. " + message);
}

function checkFile(root, relative, expected) {
  const file = join(root, relative);
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) fail("Missing file " + relative);
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== expected)
    fail("Checksum mismatch for " + relative);
}

export function verifyMigrations(root = here) {
  const path = join(root, "migration-manifest.json");
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile())
    fail("Missing migration-manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const migrations = join(root, "migrations");
  if (!lstatSync(migrations, { throwIfNoEntry: false })?.isDirectory())
    fail("Expected a migrations directory.");
  const names = Object.keys(manifest?.migrations ?? {});
  if (!names.length || names.some((name) => !/^\d{14}(?:_[\w-]+)?$/.test(name)))
    fail("Invalid migration list.");
  const actual = new Set();
  for (const entry of readdirSync(migrations, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) fail("Unexpected link in migrations: " + entry.name);
    if (entry.isDirectory()) actual.add(entry.name);
  }
  const missing = names.filter((name) => !actual.has(name));
  const extra = [...actual].filter((name) => !Object.hasOwn(manifest.migrations, name));
  if (missing.length) fail("Missing migrations: " + missing.join(", "));
  if (extra.length) fail("Unreviewed migrations: " + extra.join(", "));
  for (const name of names)
    checkFile(root, "migrations/" + name + "/migration.sql", manifest.migrations[name]);
  checkFile(root, "migrations/migration_lock.toml", manifest.lock);
  checkFile(root, "schema.prisma", manifest.schema);
  return names;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  try {
    const names = verifyMigrations();
    console.log("Verified schema, migration lock and " + names.length + " SQL migrations.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
