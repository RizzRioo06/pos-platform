import { Prisma } from "@prisma/client";
import type { CostEvent } from "./costSnapshot.service";
import type { ValidatedCreateOrder } from "./orderValidation.service";
import { snapshotRetailCost } from "./retailCost.service";
import { decrementSoldStock } from "./orderStock";
import {
  calculateOrderItemTotal,
  calculateAddOnTotal,
  calculateModifierTotal,
  type CalculationAddOn,
  type CalculationModifier,
} from "./orderCalculation.service";

export interface CalculatedLine {
  validatedItem: ValidatedCreateOrder["items"][number];
  quantity: number;
  unitPrice: number;
  addOnTotal: number;
  modifierTotal: number;
  boxFeeTotal: number;
  lineTotal: number;
  customerNote?: string | undefined;
}

function soldNames(item: {
  nameEn: string;
  nameMy: string;
  nameTh: string;
  sku?: string | null;
  hasStockTracking?: boolean;
  sendToKitchen?: boolean;
}) {
  return {
    soldSku: item.sku ?? null,
    trackedAtSale: !!item.hasStockTracking,
    sendToKitchen: item.sendToKitchen !== false,
    soldNameEn: item.nameEn,
    soldNameMy: item.nameMy,
    soldNameTh: item.nameTh,
  };
}

export function calculateCatalogLine(
  orderType: ValidatedCreateOrder["orderType"],
  validatedItem: CalculatedLine["validatedItem"],
): CalculatedLine {
  const includeBoxFee = orderType === "TAKEAWAY" || orderType === "DELIVERY";
  const menuItem = validatedItem.menuItem;
  const quantity = validatedItem.input.quantity;

  // Convert Prisma Decimal to number
  const unitPrice = Number(menuItem.price);

  // Calculate add-on total
  const addOnsForCalculation: CalculationAddOn[] = validatedItem.addOns.map((ao) => ({
    price: Number(ao.price),
  }));
  const addOnTotal = calculateAddOnTotal(addOnsForCalculation);

  // Calculate modifier total
  const modifiersForCalculation: CalculationModifier[] = validatedItem.modifierOptions.map(
    (mo) => ({
      additionalPrice: mo.extraPrice ? Number(mo.extraPrice) : null,
    }),
  );
  const modifierTotal = calculateModifierTotal(modifiersForCalculation);
  const boxFeeTotal = includeBoxFee && menuItem.boxFeeEnabled ? Number(menuItem.boxFee ?? 0) : 0;

  // Calculate line total
  const lineTotal = calculateOrderItemTotal({
    basePrice: unitPrice,
    quantity,
    addOns: addOnsForCalculation,
    modifiers: modifiersForCalculation,
    boxFee: boxFeeTotal,
  });

  return {
    validatedItem,
    quantity,
    unitPrice,
    addOnTotal,
    modifierTotal,
    boxFeeTotal,
    lineTotal,
    customerNote: validatedItem.input.customerNote?.trim() || undefined,
  };
}

// Initial and supplemental lines use identical snapshots, price components,
// stock movements and cost classification. The caller batches recipe costs.
export async function insertCatalogLine(
  tx: Prisma.TransactionClient,
  order: { id: string; orderNumber: string },
  line: CalculatedLine,
  kitchenCosts: CostEvent[],
  actorId?: string,
) {
  const orderItem = await tx.orderItem.create({
    data: {
      orderId: order.id,
      menuItemId: line.validatedItem.menuItem.id,
      ...soldNames(line.validatedItem.menuItem),
      quantity: line.quantity,
      unitPrice: new Prisma.Decimal(line.unitPrice.toString()),
      addOnTotal: new Prisma.Decimal(line.addOnTotal.toString()),
      modifierTotal: new Prisma.Decimal(line.modifierTotal.toString()),
      boxFeeTotal: new Prisma.Decimal(line.boxFeeTotal.toString()),
      lineTotal: new Prisma.Decimal(line.lineTotal.toString()),
      customerNote: line.customerNote || null,
    },
  });

  if (orderItem.sendToKitchen && orderItem.menuItemId) {
    kitchenCosts.push({
      source: { orderItemId: orderItem.id },
      menuItemId: orderItem.menuItemId,
      quantity: orderItem.quantity,
      kitchen: true,
    });
  } else await snapshotRetailCost(tx, orderItem);

  if (line.validatedItem.addOns.length > 0) {
    await tx.orderItemAddOn.createMany({
      data: line.validatedItem.addOns.map((addOn) => ({
        orderItemId: orderItem.id,
        addOnId: addOn.id,
        price: new Prisma.Decimal(Number(addOn.price).toString()),
      })),
    });
  }

  if (line.validatedItem.modifierOptions.length > 0) {
    await tx.orderItemModifier.createMany({
      data: line.validatedItem.modifierOptions.map((modifierOption) => ({
        orderItemId: orderItem.id,
        modifierOptionId: modifierOption.id,
        extraPrice: new Prisma.Decimal(
          (modifierOption.extraPrice ? Number(modifierOption.extraPrice) : 0).toString(),
        ),
      })),
    });
  }

  const menuItem = line.validatedItem.menuItem;
  if (menuItem.hasStockTracking && menuItem.stock != null) {
    await decrementSoldStock(tx, menuItem.id, line.quantity, order.orderNumber, actorId);
  }
  return orderItem;
}
