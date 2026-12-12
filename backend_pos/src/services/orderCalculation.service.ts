/**
 * Pure TypeScript utility service for calculating order pricing.
 * No database access, no external dependencies.
 * All monetary values are in Thai Baht.
 */

// ============================================================================
// Type Definitions
// ============================================================================

export interface CalculationAddOn {
  price: number;
}

export interface CalculationModifier {
  additionalPrice?: number | null;
}

export interface CalculationOrderItem {
  basePrice: number;
  quantity: number;
  addOns?: CalculationAddOn[];
  modifiers?: CalculationModifier[];
  boxFee?: number;
}

// ============================================================================
// Internal Helper Functions
// ============================================================================

/**
 * Safely converts a value to a number.
 * Returns 0 if the value is null, undefined, NaN, or negative.
 * Otherwise returns the numeric value.
 */
function toSafeNumber(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return 0;
  }
  return num;
}

/**
 * Rounds a number to 2 decimal places.
 */
function roundToTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

// ============================================================================
// Exported Functions
// ============================================================================

/**
 * Returns the sanitized base price.
 * Ensures the base price is a valid non-negative number.
 */
export function calculateItemBasePrice(basePrice: number): number {
  return toSafeNumber(basePrice);
}

/**
 * Returns the sum of all add-on prices.
 * Defaults to empty array if no add-ons provided.
 */
export function calculateAddOnTotal(addOns: CalculationAddOn[] = []): number {
  let total = 0;
  for (const addOn of addOns) {
    total += toSafeNumber(addOn.price);
  }
  return roundToTwo(total);
}

/**
 * Returns the sum of all modifier additional prices.
 * If additionalPrice is undefined or null, treats it as 0.
 * Defaults to empty array if no modifiers provided.
 */
export function calculateModifierTotal(modifiers: CalculationModifier[] = []): number {
  let total = 0;
  for (const modifier of modifiers) {
    total += toSafeNumber(modifier.additionalPrice);
  }
  return roundToTwo(total);
}

/**
 * Calculates the total price for a single order item.
 *
 * Formula: (basePrice + addOnTotal + modifierTotal + boxFee) × quantity
 *
 * Rules:
 * - Quantity less than 1 is treated as 1
 * - Box fee is applied per item when provided
 * - All prices are sanitized using toSafeNumber()
 * - Final result is rounded to 2 decimal places
 */
export function calculateOrderItemTotal(item: CalculationOrderItem): number {
  const basePrice = calculateItemBasePrice(item.basePrice);
  const addOnTotal = calculateAddOnTotal(item.addOns);
  const modifierTotal = calculateModifierTotal(item.modifiers);
  const boxFeeTotal = toSafeNumber(item.boxFee);

  // Ensure quantity is at least 1
  const quantity = Math.max(1, toSafeNumber(item.quantity));

  const itemTotal = (basePrice + addOnTotal + modifierTotal + boxFeeTotal) * quantity;
  return roundToTwo(itemTotal);
}

/**
 * Returns the sum of all order item totals.
 * Round to 2 decimal places.
 */
export function calculateSubtotal(items: CalculationOrderItem[]): number {
  let subtotal = 0;
  for (const item of items) {
    subtotal += calculateOrderItemTotal(item);
  }
  return roundToTwo(subtotal);
}

/**
 * Calculates the grand total.
 *
 * Formula: Grand Total = Subtotal + Delivery Fee
 *
 * Rules:
 * - Delivery fee defaults to 0
 * - Delivery fee is sanitized using toSafeNumber()
 * - Final result is rounded to 2 decimal places
 */
export function calculateGrandTotal(
  items: CalculationOrderItem[],
  deliveryFee: number = 0,
): number {
  const subtotal = calculateSubtotal(items);
  const safDeliveryFee = toSafeNumber(deliveryFee);
  const grandTotal = subtotal + safDeliveryFee;
  return roundToTwo(grandTotal);
}
