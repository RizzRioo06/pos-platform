import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { verifyMigrations } from "../../backend_pos/prisma/verify-migrations.mjs";
import { reviewHead } from "../check-handover.mjs";

const first = "20260101000000";
const second = "20260102000000_next";
const sql = (name) => "migrations/" + name + "/migration.sql";
const sha = (value) => createHash("sha256").update(value).digest("hex");
const fixture = {
  "schema.prisma": "// test\n",
  "migrations/migration_lock.toml": 'provider = "postgresql"\n',
  [sql(first)]: "SELECT 1;\n",
  [sql(second)]: "SELECT 2;\n",
};
const manifest = {
  schema: sha(fixture["schema.prisma"]),
  lock: sha(fixture["migrations/migration_lock.toml"]),
  migrations: { [first]: sha(fixture[sql(first)]), [second]: sha(fixture[sql(second)]) },
};
function sample(t, replacements = {}) {
  const root = mkdtempSync(join(tmpdir(), "pos-migration-guard-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, body] of Object.entries({
    ...fixture,
    "migration-manifest.json": JSON.stringify(manifest),
    ...replacements,
  })) {
    if (body === undefined) continue;
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    if (body !== null) writeFileSync(target, body, { flag: "wx" });
  }
  return root;
}

test("the product schema and full migration sequence match the reviewed manifest", () => {
  const names = verifyMigrations();
  assert.ok(names.includes("20261227000100_payment_identity_and_audit"));
  assert.ok(names.includes("20261229000300_ordering_suggestions"));
  assert.ok(names.length >= 68);
});
test("a complete source copy passes without Git or database access", (t) => {
  assert.deepEqual(verifyMigrations(sample(t)), [first, second]);
});
test("missing manifest, directory or SQL file stops the package check", (t) => {
  assert.throws(
    () => verifyMigrations(sample(t, { "migration-manifest.json": undefined })),
    /Missing migration-manifest/,
  );
  assert.throws(
    () => verifyMigrations(sample(t, { [sql(first)]: undefined })),
    /Missing migrations: 20260101000000/,
  );
  assert.throws(
    () => verifyMigrations(sample(t, { [sql(second)]: null })),
    /Missing file .*migration.sql/,
  );
});
test("unreviewed migrations and byte changes to SQL, lock or schema fail closed", (t) => {
  assert.throws(
    () => verifyMigrations(sample(t, { [sql("20260103000000_extra")]: "SELECT 3;" })),
    /Unreviewed migrations/,
  );
  for (const file of Object.keys(fixture))
    assert.throws(
      () => verifyMigrations(sample(t, { [file]: fixture[file].replace("\n", "\r\n") })),
      /Checksum mismatch/,
    );
});
test("the release check distinguishes a complete working tree from a complete commit", () => {
  const files = [first, second].map((name) => "backend_pos/prisma/" + sql(name));
  assert.deepEqual(reviewHead([first, second], files, []), []);
  assert.match(reviewHead([first, second], files.slice(1), [])[0], /20260101000000/);
  assert.match(
    reviewHead([first, second], files, ["frontend_pos/src/app/App.tsx"])[0],
    /differ from HEAD/,
  );
});
test("normal builds, migration deployment and the recovery drill check files first", () => {
  const commands = (path) =>
    JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")).scripts;
  const backend = commands("../../backend_pos/package.json");
  for (const goal of ["build", "prisma:deploy"])
    assert.match(backend[goal], /^node prisma\/verify-migrations\.mjs && /);
  assert.match(
    commands("../../package.json")["test:recovery"],
    /^node backend_pos\/prisma\/verify-migrations\.mjs && /,
  );
});
