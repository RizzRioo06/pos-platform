// Suggested cash amounts only fill the input. The cashier must still confirm payment.
const tenderSteps = [20, 50, 100, 500, 1000];
const maxAmount = 99_999_999.99; // DECIMAL(10, 2)

export function validAmount(input: string, maximum = maxAmount) {
  const text = input.trim();
  return /^(?:\d+|\d*\.\d{1,2})$/.test(text) && Number(text) <= maximum;
}

export function tenderSuggestions(total: number) {
  const roundAmounts = tenderSteps.map((step) => Math.ceil(total / step) * step);
  return [...new Set(roundAmounts)]
    .filter((amount) => amount > total && amount <= maxAmount)
    .sort((a, b) => a - b)
    .slice(0, 3);
}

export function reviewCash(input: string, total: number) {
  const text = input.trim();
  const received = Number(text);
  if (!validAmount(text) || received <= 0)
    return { valid: false, received: undefined, change: 0, missing: null } as const;
  const difference = Math.round(received * 100) - Math.round(total * 100);
  return {
    valid: difference >= 0,
    received,
    change: Math.max(0, difference) / 100,
    missing: Math.max(0, -difference) / 100,
  };
}
