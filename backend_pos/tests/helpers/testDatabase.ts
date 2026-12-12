import { prisma } from "../../src/config/prisma";
import { hashPassword } from "../../src/utils/password";

export const assertSafeTestDatabase = () => {
  const databaseUrl = process.env.DATABASE_URL ?? "";
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Refusing to run database API tests unless NODE_ENV=test.");
  }
  if (!databaseUrl || !/test/i.test(databaseUrl)) {
    throw new Error("Refusing to run database API tests because DATABASE_URL is not a test database.");
  }
};

export const clearSecurityFixtures = async () => {
  assertSafeTestDatabase();
  await prisma.menuItemModifierGroup.deleteMany({
    where: {
      OR: [
        { menuItem: { nameEn: { startsWith: "Security Test" } } },
        { modifierGroup: { nameEn: { startsWith: "Security Test" } } },
      ],
    },
  });
  await prisma.menuItemAddOn.deleteMany({
    where: { menuItem: { nameEn: { startsWith: "Security Test" } } },
  });
  await prisma.modifierOption.deleteMany({
    where: { modifierGroup: { nameEn: { startsWith: "Security Test" } } },
  });
  await prisma.modifierGroup.deleteMany({
    where: { nameEn: { startsWith: "Security Test" } },
  });
  await prisma.addOn.deleteMany({
    where: { nameEn: { startsWith: "Security Test" } },
  });
  await prisma.menuItem.deleteMany({
    where: { nameEn: { startsWith: "Security Test" } },
  });
  await prisma.category.deleteMany({
    where: { nameEn: { startsWith: "Security Test" } },
  });
  await prisma.user.deleteMany({
    where: { email: { endsWith: "@security.test" } },
  });
};

export const createSecurityUser = async (role: "ADMIN" | "WAITER", email: string) => {
  return prisma.user.create({
    data: {
      name: `${role} Security Test`,
      email,
      password: await hashPassword("secret123"),
      role,
    },
  });
};
