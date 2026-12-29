import { databaseUrl } from "../src/config/database";
import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: databaseUrl });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const ADMIN_EMAIL = process.env.ADMIN_EMAIL?.trim() ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const WAITER_EMAIL = process.env.WAITER_EMAIL?.trim() ?? "";
const WAITER_PASSWORD = process.env.WAITER_PASSWORD ?? "";

if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !WAITER_EMAIL || !WAITER_PASSWORD) {
  throw new Error("Set ADMIN_EMAIL, ADMIN_PASSWORD, WAITER_EMAIL, and WAITER_PASSWORD before seeding.");
}
const SEED_DEMO_OPERATIONAL_DATA = process.env.SEED_DEMO_OPERATIONAL_DATA === "true";
if (process.env.DEMO_MODE === "true")
  throw new Error("Use the dedicated demo:seed command for the isolated demo database.");

const seedAdmin = async () => {
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);

  await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: {
      name: "Admin",
      password: passwordHash,
      role: "ADMIN",
    },
    create: {
      name: "Admin",
      email: ADMIN_EMAIL,
      password: passwordHash,
      role: "ADMIN",
    },
  });
};

const seedWaiter = async () => {
  const email = WAITER_EMAIL;
  const passwordHash = await bcrypt.hash(WAITER_PASSWORD, 10);

  await prisma.user.upsert({
    where: { email },
    update: {
      name: "Waiter",
      password: passwordHash,
      role: "WAITER",
    },
    create: {
      name: "Waiter",
      email,
      password: passwordHash,
      role: "WAITER",
    },
  });
};

const seedCategories = async () => {
  const categories = [
    {
      nameEn: "Daily Menu",
      nameMy: "နေ့စဉ်မီနူး",
      nameTh: "เมนูประจำวัน",
      description: "Daily menu",
    },
    {
      nameEn: "Special Menu",
      scheduledOnly: true,
      nameMy: "မီနူးအထူး",
      nameTh: "เมนูพิเศษ",
      description: "Weekly special menu",
    },
    {
      nameEn: "Drink Menu",
      nameMy: "မီနူးအဖျော်ယမကာ",
      nameTh: "เมนูเครื่องดื่ม",
      description: "Juices and drinks",
    },
    {
      nameEn: "Drinks",
      nameMy: "အဖျော်ယမကာ",
      nameTh: "เครื่องดื่ม",
      description: "Tea and drinks",
    },
    {
      nameEn: "Food",
      nameMy: "အစားအစာ",
      nameTh: "อาหาร",
      description: "Main dishes",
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
      nameMy: "မုန့်",
      nameTh: "ของว่าง",
      description: "Snacks and sides",
    },
    {
      nameEn: "Desserts",
      nameMy: "Desserts",
      nameTh: "Desserts",
      description: "Sweet dishes and puddings",
    },
  ];

  for (const category of categories) {
    const existing = await prisma.category.findFirst({
      where: { nameEn: category.nameEn },
    });

    if (!existing) {
      await prisma.category.create({
        data: { ...category, isActive: true },
      });
    }
  }
};

const randomInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;

const pickRandom = <T>(items: readonly T[]): T => {
  if (items.length === 0) {
    throw new Error("pickRandom requires a non-empty array");
  }
  return items[randomInt(0, items.length - 1)]!;
};
const seedMenuItems = async () => {
  const menuItems = [
    { nameEn: "Milk Tea", category: "Drinks", price: 35, stock: 100, descriptionEn: "Classic sweet milk tea", allowAddOns: true, allowModifiers: true },
    { nameEn: "Green Tea", category: "Drinks", price: 30, stock: 120, descriptionEn: "Fresh green tea", allowAddOns: true, allowModifiers: true },
    { nameEn: "Iced Coffee", category: "Drinks", price: 40, stock: 90, descriptionEn: "Cold coffee with milk", allowAddOns: true, allowModifiers: true },
    { nameEn: "Mohinga", category: "Noodles", price: 60, stock: 50, descriptionEn: "Myanmar fish noodle soup", allowAddOns: true, allowModifiers: true },
    { nameEn: "Shan Noodles", category: "Noodles", price: 55, stock: 45, descriptionEn: "Shan-style noodles", allowAddOns: true, allowModifiers: true },
    { nameEn: "Chicken Curry Rice", category: "Rice Dishes", price: 70, stock: 60, descriptionEn: "Chicken curry with rice", allowAddOns: true, allowModifiers: true },
    { nameEn: "Pork Curry Rice", category: "Rice Dishes", price: 75, stock: 55, descriptionEn: "Pork curry with rice", allowAddOns: true, allowModifiers: true },
    { nameEn: "Spring Rolls", category: "Snacks", price: 45, stock: null, descriptionEn: "Crispy spring rolls", allowAddOns: false, allowModifiers: true },
    { nameEn: "Samusa", category: "Snacks", price: 35, stock: null, descriptionEn: "Crispy samusa", allowAddOns: false, allowModifiers: true },
    { nameEn: "Shan Dessert", category: "Desserts", price: 40, stock: null, descriptionEn: "Sweet Shan dessert", allowAddOns: true, allowModifiers: false },
  ];

  for (const item of menuItems) {
    const category = await prisma.category.findFirst({ where: { nameEn: item.category } });
    if (!category) continue;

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
      await prisma.menuItem.update({ where: { id: existing.id }, data });
    } else {
      await prisma.menuItem.create({ data });
    }
  }
};

const seedOrders = async () => {
  const existingSeeded = await prisma.order.count({
    where: { paymentNote: "SEED:DEMO" },
  });
  if (existingSeeded > 0) return;

  const menuItems = await prisma.menuItem.findMany({
    where: { isActive: true, isAvailable: true },
  });
  if (menuItems.length === 0) return;

  const tables = await prisma.table.findMany({ where: { isActive: true } });

  const weightByName = new Map([
    ["Milk Tea", 5],
    ["Mohinga", 4],
    ["Shan Noodles", 3],
  ]);
  const weightedMenuItems = menuItems.flatMap((item) => {
    const weight = weightByName.get(item.nameEn) ?? 1;
    return Array.from({ length: weight }, () => item);
  });

  const orderCount = 500;
  const existingCount = await prisma.order.count();
  const hourSlots = [9, 11, 12, 13, 18, 19, 20];
  const minuteSlots = [0, 10, 20, 30, 40, 50];

  for (let i = 0; i < orderCount; i += 1) {
    const orderTypeRoll = Math.random();
    const orderType =
      orderTypeRoll < 0.55 ? "DINE_IN" : orderTypeRoll < 0.8 ? "TAKEAWAY" : "DELIVERY";

    const paymentMethod = Math.random() < 0.55 ? "CASH" : "PROMPTPAY";

    const dateRoll = Math.random();
    const dayOffset = dateRoll < 0.4 ? 0 : dateRoll < 0.75 ? randomInt(1, 6) : randomInt(7, 29);
    const createdAt = new Date();
    createdAt.setDate(createdAt.getDate() - dayOffset);
    createdAt.setHours(pickRandom(hourSlots), pickRandom(minuteSlots), 0, 0);

    const paidAt = new Date(createdAt);
    paidAt.setMinutes(paidAt.getMinutes() + randomInt(3, 25));

    const itemCount = randomInt(1, 4);
    const itemMap = new Map<string, { item: (typeof menuItems)[number]; qty: number }>();

    for (let j = 0; j < itemCount; j += 1) {
      const item = pickRandom(weightedMenuItems);
      const entry = itemMap.get(item.id);
      if (entry) {
        entry.qty += 1;
      } else {
        itemMap.set(item.id, { item, qty: 1 });
      }
    }

    let subtotal = 0;
    const orderItems = Array.from(itemMap.values()).map(({ item, qty }) => {
      const unitPrice = Number(item.price);
      const lineTotal = unitPrice * qty;
      subtotal += lineTotal;
      return {
        menuItemId: item.id,
        quantity: qty,
        unitPrice: new Prisma.Decimal(unitPrice),
        addOnTotal: new Prisma.Decimal(0),
        modifierTotal: new Prisma.Decimal(0),
        lineTotal: new Prisma.Decimal(lineTotal),
      };
    });

    const deliveryFee = orderType === "DELIVERY" ? randomInt(10, 30) : 0;
    const grandTotal = subtotal + deliveryFee;
    const receivedAmount = paymentMethod === "CASH" ? grandTotal + randomInt(0, 20) : grandTotal;
    const changeAmount = Math.max(receivedAmount - grandTotal, 0);

    const table = orderType === "DINE_IN" && tables.length > 0 ? pickRandom(tables) : null;

    await prisma.order.create({
      data: {
        orderNumber: `ORD-${String(existingCount + i + 1).padStart(4, "0")}`,
        orderType,
        status: "COMPLETED",
        paymentStatus: "PAID",
        paymentMethod,
        paidAt,
        receivedAmount: new Prisma.Decimal(receivedAmount),
        changeAmount: new Prisma.Decimal(changeAmount),
        paymentNote: "SEED:DEMO",
        customerName:
          orderType === "DELIVERY"
            ? "Delivery Customer"
            : orderType === "TAKEAWAY"
              ? "Takeaway Customer"
              : null,
        tableId: table?.id ?? null,
        tableNumber: table?.name ?? null,
        deliveryAddress: orderType === "DELIVERY" ? "Downtown, Yangon" : null,
        deliveryFee: new Prisma.Decimal(deliveryFee),
        subtotal: new Prisma.Decimal(subtotal),
        grandTotal: new Prisma.Decimal(grandTotal),
        createdAt,
        items: {
          create: orderItems,
        },
      },
    });
  }
};

const seedAddOns = async () => {
  const addOns = [
    { nameEn: "Extra Milk", nameMy: "Extra Milk", nameTh: "Extra Milk", price: 10 },
    { nameEn: "Condensed Milk", nameMy: "Condensed Milk", nameTh: "Condensed Milk", price: 10 },
    { nameEn: "Pearl", nameMy: "Pearl", nameTh: "Pearl", price: 15 },
    { nameEn: "Extra Egg", nameMy: "Extra Egg", nameTh: "Extra Egg", price: 15 },
    { nameEn: "Extra Chicken", nameMy: "Extra Chicken", nameTh: "Extra Chicken", price: 25 },
    { nameEn: "Extra Noodles", nameMy: "Extra Noodles", nameTh: "Extra Noodles", price: 20 },
    { nameEn: "Fried Garlic", nameMy: "Fried Garlic", nameTh: "Fried Garlic", price: 5 },
  ];

  for (const addOn of addOns) {
    const existing = await prisma.addOn.findFirst({
      where: { nameEn: addOn.nameEn },
    });

    if (existing) {
      await prisma.addOn.update({
        where: { id: existing.id },
        data: { ...addOn, price: new Prisma.Decimal(addOn.price), isActive: true },
      });
    } else {
      await prisma.addOn.create({
        data: { ...addOn, price: new Prisma.Decimal(addOn.price), isActive: true },
      });
    }
  }
};

const seedModifierGroups = async () => {
  const groups = [
    {
      nameEn: "Sugar Level",
      nameMy: "Sugar Level",
      nameTh: "Sugar Level",
      isRequired: true,
      options: [
        { nameEn: "No Sugar", extraPrice: 0, isDefault: false },
        { nameEn: "Less Sugar", extraPrice: 0, isDefault: false },
        { nameEn: "Normal Sugar", extraPrice: 0, isDefault: true },
        { nameEn: "Extra Sugar", extraPrice: 0, isDefault: false },
      ],
    },
    {
      nameEn: "Ice Level",
      nameMy: "Ice Level",
      nameTh: "Ice Level",
      isRequired: true,
      options: [
        { nameEn: "No Ice", extraPrice: 0, isDefault: false },
        { nameEn: "Less Ice", extraPrice: 0, isDefault: false },
        { nameEn: "Normal Ice", extraPrice: 0, isDefault: true },
      ],
    },
    {
      nameEn: "Spice Level",
      nameMy: "Spice Level",
      nameTh: "Spice Level",
      isRequired: true,
      options: [
        { nameEn: "Mild", extraPrice: 0, isDefault: true },
        { nameEn: "Medium", extraPrice: 0, isDefault: false },
        { nameEn: "Spicy", extraPrice: 0, isDefault: false },
      ],
    },
    {
      nameEn: "Size",
      nameMy: "Size",
      nameTh: "Size",
      isRequired: true,
      options: [
        { nameEn: "Regular", extraPrice: 0, isDefault: true },
        { nameEn: "Large", extraPrice: 10, isDefault: false },
      ],
    },
  ];

  for (const group of groups) {
    const existingGroup = await prisma.modifierGroup.findFirst({
      where: { nameEn: group.nameEn },
    });

    const savedGroup = existingGroup
      ? await prisma.modifierGroup.update({
          where: { id: existingGroup.id },
          data: {
            nameMy: group.nameMy,
            nameTh: group.nameTh,
            isActive: true,
          },
        })
      : await prisma.modifierGroup.create({
          data: {
            nameEn: group.nameEn,
            nameMy: group.nameMy,
            nameTh: group.nameTh,
            isActive: true,
          },
        });

    for (const [index, option] of group.options.entries()) {
      const existingOption = await prisma.modifierOption.findFirst({
        where: { modifierGroupId: savedGroup.id, nameEn: option.nameEn },
      });

      if (existingOption) {
        await prisma.modifierOption.update({
          where: { id: existingOption.id },
          data: {
            nameMy: option.nameEn,
            nameTh: option.nameEn,
            extraPrice: new Prisma.Decimal(option.extraPrice),
            orderIndex: index,
            isActive: true,
          },
        });
      } else {
        await prisma.modifierOption.create({
          data: {
            modifierGroupId: savedGroup.id,
            nameEn: option.nameEn,
            nameMy: option.nameEn,
            nameTh: option.nameEn,
            extraPrice: new Prisma.Decimal(option.extraPrice),
            orderIndex: index,
            isActive: true,
          },
        });
      }
    }
  }
};

const seedCustomizationAssignments = async () => {
  const menuItems = await prisma.menuItem.findMany({
    include: { category: true },
  });
  const addOns = await prisma.addOn.findMany({ where: { isActive: true } });
  const modifierGroups = await prisma.modifierGroup.findMany({
    where: { isActive: true },
  });

  const addOnByName = new Map(addOns.map((addOn) => [addOn.nameEn, addOn]));
  const groupByName = new Map(modifierGroups.map((group) => [group.nameEn, group]));

  const assign = async (
    item: (typeof menuItems)[number],
    addOnNames: string[],
    groupNames: string[],
  ) => {
    const selectedAddOns = addOnNames
      .map((name) => addOnByName.get(name))
      .filter(Boolean) as typeof addOns;
    const selectedGroups = groupNames
      .map((name) => groupByName.get(name))
      .filter(Boolean) as typeof modifierGroups;

    await prisma.menuItem.update({
      where: { id: item.id },
      data: {
        allowAddOns: selectedAddOns.length > 0,
        allowModifiers: selectedGroups.length > 0,
      },
    });

    await prisma.menuItemAddOn.deleteMany({ where: { menuItemId: item.id } });
    if (selectedAddOns.length > 0) {
      await prisma.menuItemAddOn.createMany({
        data: selectedAddOns.map((addOn) => ({
          menuItemId: item.id,
          addOnId: addOn.id,
        })),
        skipDuplicates: true,
      });
    }

    await prisma.menuItemModifierGroup.deleteMany({ where: { menuItemId: item.id } });
    if (selectedGroups.length > 0) {
      await prisma.menuItemModifierGroup.createMany({
        data: selectedGroups.map((group) => ({
          menuItemId: item.id,
          modifierGroupId: group.id,
        })),
        skipDuplicates: true,
      });
    }
  };

  for (const item of menuItems) {
    if (item.category.nameEn === "Drinks") {
      await assign(
        item,
        ["Extra Milk", "Condensed Milk", "Pearl"],
        ["Sugar Level", "Ice Level", "Size"],
      );
    } else if (item.category.nameEn === "Noodles") {
      await assign(
        item,
        ["Extra Egg", "Extra Chicken", "Extra Noodles", "Fried Garlic"],
        ["Spice Level", "Size"],
      );
    } else if (item.category.nameEn === "Rice Dishes") {
      await assign(item, ["Extra Egg", "Extra Chicken", "Fried Garlic"], ["Spice Level", "Size"]);
    } else if (item.category.nameEn === "Snacks") {
      await assign(item, ["Fried Garlic"], ["Spice Level"]);
    } else {
      await assign(item, ["Condensed Milk", "Pearl"], ["Size"]);
    }
  }
};

const seedIngredients = async () => {
  const ingredients = [
    { name: "Milk", name_mm: "နွားနို့", unit: "ml", current_stock: 5000, minimum_stock: 1000 },
    {
      name: "Tea Leaves",
      name_mm: "လက်ဖက်ရွက်",
      unit: "g",
      current_stock: 3000,
      minimum_stock: 500,
    },
    { name: "Sugar", name_mm: "သကြား", unit: "g", current_stock: 4000, minimum_stock: 500 },
    {
      name: "Coffee Powder",
      name_mm: "ကော်ဖီမှုန့်",
      unit: "g",
      current_stock: 2000,
      minimum_stock: 300,
    },
    { name: "Chicken", name_mm: "ကြက်သား", unit: "g", current_stock: 8000, minimum_stock: 1000 },
    {
      name: "Rice Noodles",
      name_mm: "ဆန်ခေါက်ဆွဲ",
      unit: "g",
      current_stock: 6000,
      minimum_stock: 1000,
    },
    { name: "Egg", name_mm: "ကြက်ဥ", unit: "pcs", current_stock: 200, minimum_stock: 30 },
    { name: "Cooking Oil", name_mm: "ဆီ", unit: "ml", current_stock: 10000, minimum_stock: 2000 },
  ];
  for (const ingredient of ingredients) {
    const existing = await prisma.ingredient.findFirst({ where: { name: ingredient.name } });
    const saved = existing
      ? existing
      : await prisma.ingredient.create({ data: ingredient });

    if (saved.current_stock > 0) {
      const batchExists = await prisma.inventoryBatch.findFirst({
        where: { ingredient_id: saved.id },
      });

      if (!batchExists) {
        await prisma.inventoryBatch.create({
          data: {
            ingredient_id: saved.id,
            original_quantity: saved.current_stock,
            remaining_quantity: saved.current_stock,
            unit_cost: 0,
            total_cost: 0,
            purchased_at: new Date(),
          },
        });
      }
    }
  }
};

type ExpenseType = "INVENTORY" | "OTHER";

const seedRecipeItems = async () => {
  const milkTea = await prisma.menuItem.findFirst({ where: { nameEn: "Milk Tea" } });
  const greenTea = await prisma.menuItem.findFirst({ where: { nameEn: "Green Tea" } });
  const icedCoffee = await prisma.menuItem.findFirst({ where: { nameEn: "Iced Coffee" } });
  const mohinga = await prisma.menuItem.findFirst({ where: { nameEn: "Mohinga" } });
  const shanNoodles = await prisma.menuItem.findFirst({ where: { nameEn: "Shan Noodles" } });
  const milk = await prisma.ingredient.findFirst({ where: { name: "Milk" } });
  const teaLeaves = await prisma.ingredient.findFirst({ where: { name: "Tea Leaves" } });
  const sugar = await prisma.ingredient.findFirst({ where: { name: "Sugar" } });
  const coffee = await prisma.ingredient.findFirst({ where: { name: "Coffee Powder" } });
  const chicken = await prisma.ingredient.findFirst({ where: { name: "Chicken" } });
  const noodles = await prisma.ingredient.findFirst({ where: { name: "Rice Noodles" } });
  const recipes = [];
  if (milkTea && milk && teaLeaves && sugar) {
    recipes.push(
      { menu_id: milkTea.id, ingredient_id: milk.id, quantity: 200 },
      { menu_id: milkTea.id, ingredient_id: teaLeaves.id, quantity: 20 },
      { menu_id: milkTea.id, ingredient_id: sugar.id, quantity: 15 },
    );
  }
  if (greenTea && teaLeaves && sugar) {
    recipes.push(
      { menu_id: greenTea.id, ingredient_id: teaLeaves.id, quantity: 20 },
      { menu_id: greenTea.id, ingredient_id: sugar.id, quantity: 10 },
    );
  }
  if (icedCoffee && milk && coffee && sugar) {
    recipes.push(
      { menu_id: icedCoffee.id, ingredient_id: coffee.id, quantity: 25 },
      { menu_id: icedCoffee.id, ingredient_id: milk.id, quantity: 150 },
      { menu_id: icedCoffee.id, ingredient_id: sugar.id, quantity: 15 },
    );
  }
  if (mohinga && chicken && noodles) {
    recipes.push(
      { menu_id: mohinga.id, ingredient_id: chicken.id, quantity: 120 },
      { menu_id: mohinga.id, ingredient_id: noodles.id, quantity: 180 },
    );
  }
  if (shanNoodles && chicken && noodles) {
    recipes.push(
      { menu_id: shanNoodles.id, ingredient_id: chicken.id, quantity: 100 },
      { menu_id: shanNoodles.id, ingredient_id: noodles.id, quantity: 200 },
    );
  }
  await prisma.recipeItem.createMany({ data: recipes, skipDuplicates: true });
};

const seedExpenses = async () => {
  const milk = await prisma.ingredient.findFirst({ where: { name: "Milk" } });
  const sugar = await prisma.ingredient.findFirst({ where: { name: "Sugar" } });
  const chicken = await prisma.ingredient.findFirst({ where: { name: "Chicken" } });
  const expenses: Array<{
    title: string;
    amount: number;
    type: ExpenseType;
    ingredient_id: number | null;
    notes: string;
    expense_date: Date;
  }> = [
    {
      title: "Milk Restock",
      amount: 1200,
      type: "INVENTORY",
      ingredient_id: milk?.id ?? null,
      notes: "Morning milk supplier",
      expense_date: new Date("2026-05-15"),
    },
    {
      title: "Sugar Purchase",
      amount: 800,
      type: "INVENTORY",
      ingredient_id: sugar?.id ?? null,
      notes: "Sugar supplier delivery",
      expense_date: new Date("2026-05-16"),
    },
    {
      title: "Chicken Purchase",
      amount: 2500,
      type: "INVENTORY",
      ingredient_id: chicken?.id ?? null,
      notes: "Fresh chicken stock",
      expense_date: new Date("2026-05-17"),
    },
    {
      title: "Electricity Bill",
      amount: 1800,
      type: "OTHER",
      ingredient_id: null,
      notes: "Monthly electricity payment",
      expense_date: new Date("2026-05-18"),
    },
    {
      title: "Motorbike Repair",
      amount: 900,
      type: "OTHER",
      ingredient_id: null,
      notes: "Delivery bike repair",
      expense_date: new Date("2026-05-18"),
    },
    {
      title: "Packaging Boxes",
      amount: 600,
      type: "OTHER",
      ingredient_id: null,
      notes: "Takeaway packaging",
      expense_date: new Date("2026-05-19"),
    },
  ];
  for (const expense of expenses) {
    const existing = await prisma.expense.findFirst({
      where: { title: expense.title, expense_date: expense.expense_date },
    });
    if (!existing) {
      await prisma.expense.create({ data: expense });
    }
  }
};
const seedTables = async () => {
  const tables = ["Table1", "Table2", "Table3", "Table4", "Table5", "Table6", "VIP-1", "VIP-2"];
  for (const tableName of tables) {
    const existing = await prisma.table.findFirst({ where: { name: tableName } });
    if (!existing) {
      await prisma.table.create({ data: { name: tableName, isActive: true } });
    }
  }
};
const main = async () => {
  await seedAdmin();
  await seedWaiter();

  // Normal setup provisions users only. Samples are always an explicit choice.
  if (process.env.SEED_SAMPLE_CATALOG !== "true" && !SEED_DEMO_OPERATIONAL_DATA) return;
  await seedTables();

  await seedCategories();
  await seedMenuItems();

  // Operational demo rows are opt-in. A normal seed must not recreate orders
  // or expenses after clean:operational has removed transactional data.
  if (SEED_DEMO_OPERATIONAL_DATA) {
    await seedOrders();
  }

  await seedAddOns();
  await seedModifierGroups();
  await seedCustomizationAssignments();

  await seedIngredients();

  await seedRecipeItems();

  if (SEED_DEMO_OPERATIONAL_DATA) {
    await seedExpenses();
  }
};

main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
