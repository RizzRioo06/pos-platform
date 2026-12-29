import { z } from "zod";

// Monetary inputs must fit the existing PostgreSQL DECIMAL(10,2) columns exactly.
export const money = z
  .number()
  .nonnegative()
  .max(99_999_999.99)
  .multipleOf(0.01, "Use at most two decimal places");
