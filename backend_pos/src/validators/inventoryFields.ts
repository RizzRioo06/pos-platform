import { ApiError } from "../utils/errors";

// Older forms post numeric strings. Reject blank fields, arrays, booleans
// and null instead of allowing Number() to convert them to zero or one.
function numericField(value: unknown, field: string) {
  const num = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof num !== "number" || !Number.isFinite(num))
    throw new ApiError(400, field + " is invalid");
  return num;
}

export function inventoryId(value: unknown, field: string) {
  const id = numericField(value, field);
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647)
    throw new ApiError(400, field + " is invalid");
  return id;
}

export function positiveNumber(value: unknown, field: string) {
  const num = numericField(value, field);
  if (num <= 0) throw new ApiError(400, field + " must be > 0");
  return num;
}

export function nonNegativeNumber(value: unknown, field: string) {
  const num = numericField(value, field);
  if (num < 0) throw new ApiError(400, field + " must be >= 0");
  return num;
}

export function requiredText(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw new ApiError(400, field + " is required");
  return value.trim();
}
