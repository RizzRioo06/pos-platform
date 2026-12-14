import { databaseUrl } from "../src/config/database";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: databaseUrl });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const categories = [
  {
    nameEn: "Drinks",
    nameMy: "Drinks",
    nameTh: "Drinks",
    description: "Tea, coffee, and beverages",
  },
  {
    nameEn: "Noodles",
    nameMy: "Noodles",
    nameTh: "Noodles",
    description: "Noodle soups and dry noodles",
  },
  {
    nameEn: "Rice Dishes",
    nameMy: "Rice Dishes",
    nameTh: "Rice Dishes",
    description: "Rice plates and curry meals",
  },
  {
    nameEn: "Snacks",
    nameMy: "Snacks",
    nameTh: "Snacks",
    description: "Snacks and sides",
  },
  {
    nameEn: "Desserts",
    nameMy: "Desserts",
    nameTh: "Desserts",
    description: "Sweet dishes and puddings",
  },
];

const menuItems = [
  {
    nameEn: "Milk Tea",
    category: "Drinks",
    price: 35,
    stock: 100,
    descriptionEn: "Classic sweet milk tea",
    allowAddOns: true,
    allowModifiers: true,
  },
  {
    nameEn: "Green Tea",
    category: "Drinks",
    price: 30,
    stock: 120,
    descriptionEn: "Fresh green tea",
    allowAddOns: true,
    allowModifiers: true,
  },
  {
    nameEn: "Iced Coffee",
    category: "Drinks",
    price: 40,
    stock: 90,
    descriptionEn: "Cold coffee with milk",
    allowAddOns: true,
    allowModifiers: true,
  },
  {
    nameEn: "Mohinga",
    category: "Noodles",
    price: 60,
    stock: 50,
    descriptionEn: "Myanmar fish noodle soup",
    allowAddOns: true,
    allowModifiers: true,
  },
  {
    nameEn: "Shan Noodles",
    category: "Noodles",
    price: 55,
    stock: 45,
    descriptionEn: "Shan-style noodles",
    allowAddOns: true,
    allowModifiers: true,
  },
  {
    nameEn: "Chicken Curry Rice",
    category: "Rice Dishes",
    price: 70,
    stock: 60,
    descriptionEn: "Chicken curry with rice",
    allowAddOns: true,
    allowModifiers: true,
  },
  {
    nameEn: "Pork Curry Rice",
    category: "Rice Dishes",
    price: 75,
    stock: 55,
    descriptionEn: "Pork curry with rice",
    allowAddOns: true,
    allowModifiers: true,
  },
  {
    nameEn: "Spring Rolls",
    category: "Snacks",
    price: 45,
    stock: null,
    descriptionEn: "Crispy spring rolls",
    allowAddOns: false,
    allowModifiers: true,
  },
  {
    nameEn: "Samusa",
    category: "Snacks",
    price: 35,
    stock: null,
    descriptionEn: "Crispy samusa",
    allowAddOns: false,
    allowModifiers: true,
  },
  {
    nameEn: "Shan Dessert",
    category: "Desserts",
    price: 40,
    stock: null,
    descriptionEn: "Sweet Shan dessert",
    allowAddOns: true,
    allowModifiers: false,
  },
];

const findOrCreateCategory = async (category: (typeof categories)[number]) => {
  const existing = await prisma.category.findFirst({ where: { nameEn: category.nameEn } });

  if (existing) {
    return prisma.category.update({
      where: { id: existing.id },
      data: { ...category, isActive: true },
    });
  }

  return prisma.category.create({
    data: { ...category, isActive: true },
  });
};

const main = async () => {
  const categoryByName = new Map<string, { id: string }>();

  for (const category of categories) {
    const saved = await findOrCreateCategory(category);
    categoryByName.set(saved.nameEn, saved);
  }

  for (const item of menuItems) {
    const category = categoryByName.get(item.category);
    if (!category) {
      throw new Error(`Missing category: ${item.category}`);
    }

    const hasStockTracking = item.stock !== null;
    const existing = await prisma.menuItem.findFirst({ where: { nameEn: item.nameEn } });
    const data = {
      categoryId: category.id,
      nameEn: item.nameEn,
      nameMy: item.nameEn,
      nameTh: item.nameEn,
      descriptionEn: item.descriptionEn,
      descriptionMy: item.descriptionEn,
      descriptionTh: item.descriptionEn,
      price: new Prisma.Decimal(item.price),
      isAvailable: true,
      isActive: true,
      allowAddOns: item.allowAddOns,
      allowModifiers: item.allowModifiers,
      hasStockTracking,
      stock: item.stock,
      initialStock: item.stock,
    };

    if (existing) {
      await prisma.menuItem.update({
        where: { id: existing.id },
        data,
      });
    } else {
      await prisma.menuItem.create({ data });
    }
  }

  const count = await prisma.menuItem.count({ where: { isActive: true } });
  console.log(`Seeded menu items. Active menu item count: ${count}`);
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
