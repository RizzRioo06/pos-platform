import "dotenv/config";

const parseNumber = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? "development",
  HOST: process.env.HOST ?? "0.0.0.0",
  PORT: parseNumber(process.env.PORT, 4000),
  JWT_SECRET: process.env.JWT_SECRET ?? "",
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN ?? "7d",
  JWT_REMEMBER_EXPIRES_IN: process.env.JWT_REMEMBER_EXPIRES_IN ?? "365d",
  BCRYPT_SALT_ROUNDS: parseNumber(process.env.BCRYPT_SALT_ROUNDS, 10),
  TRUST_PROXY: process.env.TRUST_PROXY ?? (process.env.NODE_ENV === "production" ? "1" : "false"),
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? "*",
  QR_BASE_URL: process.env.QR_BASE_URL ?? "",
  SHOP_TIME_ZONE: process.env.SHOP_TIME_ZONE ?? "Asia/Bangkok",
  REDIS_URL: process.env.REDIS_URL ?? "",
  DASHBOARD_CACHE_TTL_SECONDS: parseNumber(process.env.DASHBOARD_CACHE_TTL_SECONDS, 30),
  MENU_CACHE_TTL_SECONDS: parseNumber(process.env.MENU_CACHE_TTL_SECONDS, 600),
  MENU_CACHE_RESTAURANT_ID: process.env.MENU_CACHE_RESTAURANT_ID ?? "default",
  MENU_CACHE_BRANCH_ID: process.env.MENU_CACHE_BRANCH_ID ?? "default",
  PRINT_BRANCH_ID: process.env.PRINT_BRANCH_ID ?? "default",
  KITCHEN_PRINTER_ID: process.env.KITCHEN_PRINTER_ID ?? "kitchen",
  PRINT_JOB_MAX_ATTEMPTS: parseNumber(process.env.PRINT_JOB_MAX_ATTEMPTS, 3),
  PRINT_JOB_BATCH_SIZE: parseNumber(process.env.PRINT_JOB_BATCH_SIZE, 20),
  ORDER_IDEMPOTENCY_IN_PROGRESS_TIMEOUT_SECONDS: parseNumber(
    process.env.ORDER_IDEMPOTENCY_IN_PROGRESS_TIMEOUT_SECONDS,
    120,
  ),
};

if (!env.JWT_SECRET) {
  throw new Error("JWT_SECRET is required");
}
