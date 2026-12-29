import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import bcrypt from "bcrypt";
import { createInitialAdmin, readInitialAdmin } from "../../scripts/admin/initLocal";
import { login } from "../../src/services/auth.service";
import { prisma } from "../../src/config/prisma";
import { assertSafeTestDatabase } from "../helpers/testDatabase";

test("first login checks both local files and refuses alternate targets and invalid credentials", () => {
  const password = "a".repeat(64);
  const compose = [
    "DEPLOYMENT_ID=pos-platform-local",
    "POSTGRES_USER=pos_local",
    "POSTGRES_DB=pos_local",
    "POSTGRES_PORT=55432",
    "POSTGRES_PASSWORD=" + password,
  ].join("\n");
  const backend = [
    "NODE_ENV=development",
    "DEPLOYMENT_ID=pos-platform-local",
    "DATABASE_URL=postgresql://pos_local:" + password + "@127.0.0.1:55432/pos_local",
    "ADMIN_EMAIL=Admin@example.invalid",
    "ADMIN_PASSWORD=" + randomUUID(),
  ].join("\n");
  assert.equal(readInitialAdmin(backend, compose).account.email, "admin@example.invalid");
  for (const bad of [
    backend.replace("development", "production"),
    backend.replace("127.0.0.1", "db"),
    backend.replace("55432", "55433"),
    backend.replace("/pos_local\n", "/pos_platform_test\n"),
    backend.replace("/pos_local\n", "/pos_local?host=other\n"),
    backend.replace("Admin@example.invalid", ""),
    backend.replace(/ADMIN_PASSWORD=.*/, "ADMIN_PASSWORD=short"),
  ])
    assert.throws(() => readInitialAdmin(bad, compose), /local/);
  assert.throws(
    () => readInitialAdmin(backend, compose.replace(password, "b".repeat(64))),
    /matching/,
  );
});

test("first admin setup never resets, unlocks or promotes an existing account", async () => {
  assertSafeTestDatabase();
  const email = randomUUID() + "@example.invalid";
  const hash = await bcrypt.hash(randomUUID(), 4);
  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.user.count();
      const created = await createInitialAdmin(tx, email, hash);
      assert.equal(created, existing === 0);
      if (!created) {
        assert.equal(await tx.user.count(), existing);
        return;
      }
      const owner = await tx.user.findUniqueOrThrow({ where: { email } });
      assert.equal(owner.role, "ADMIN");
      assert.ok(owner.password === hash);
      const before = await tx.user.update({
        where: { email },
        data: { role: "WAITER", failedLoginAttempts: 4, lockedUntil: new Date(Date.now() + 60000) },
      });
      assert.equal(await createInitialAdmin(tx, email, "unused"), false);
      assert.equal(await createInitialAdmin(tx, "other-" + email, "unused"), false);
      const after = await tx.user.findUniqueOrThrow({ where: { email } });
      assert.equal(after.role, before.role);
      assert.equal(after.failedLoginAttempts, before.failedLoginAttempts);
      assert.deepEqual(after.lockedUntil, before.lockedUntil);
      assert.ok(after.password === before.password);
      assert.equal(await tx.user.count(), 1);
      await tx.user.delete({ where: { email } });
    });
  } finally {
    await prisma.$disconnect();
  }
});

test("simultaneous first runs create one working login on an empty test shop", async (t) => {
  assertSafeTestDatabase();
  const emails = [randomUUID() + "@example.invalid", randomUUID() + "@example.invalid"];
  const password = randomUUID();
  const hash = await bcrypt.hash(password, 4);
  try {
    if (await prisma.user.count()) {
      t.skip("First-login race requires an empty test shop");
      return;
    }
    const attempts = await Promise.allSettled(
      emails.map((email) => prisma.$transaction((tx) => createInitialAdmin(tx, email, hash))),
    );
    const created = attempts.map((result) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
    assert.deepEqual([...created].sort(), [false, true]);
    const account = await login(emails[created.indexOf(true)]!, password);
    assert.equal(account.user.role, "ADMIN");
    assert.ok(account.token);
    assert.equal(await prisma.user.count(), 1);
  } finally {
    await prisma.user.deleteMany({ where: { email: { in: emails }, password: hash } });
    await prisma.$disconnect();
  }
});
