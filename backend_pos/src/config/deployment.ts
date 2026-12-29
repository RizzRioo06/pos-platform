import path from "node:path";
import { isIP } from "node:net";
import { assertDemoTarget, DEMO_DATABASE, HOSTED_DEMO_DATABASE } from "../demo/target";

type Input = Record<string, string | undefined>;
const invalid = (key: string, rule: string): never => {
  throw new Error(`Invalid configuration: ${key} ${rule}`);
};
const localHost = (h: string) =>
  h === "localhost" ||
  h === "[::1]" ||
  (isIP(h) === 4 &&
    (/^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)));

export const httpOrigin = (value: string | undefined, key: string, production: boolean) => {
  let u: URL;
  if (!value?.trim()) return invalid(key, "is required");
  try {
    u = new URL(value.trim());
  } catch {
    return invalid(key, "must be an HTTP(S) origin");
  }
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.pathname !== "/" ||
    u.search ||
    u.hash ||
    u.port === "0" ||
    u.hostname.endsWith(".invalid")
  )
    return invalid(key, "must be an origin without credentials, paths, or placeholders");
  if (production && u.protocol !== "https:") return invalid(key, "must use HTTPS in production");
  if (!production && !localHost(u.hostname))
    return invalid(key, "must use a local host outside production");
  return u.origin;
};

export const readDatabaseUrl = (value: string | undefined, mode: string) => {
  if (!["development", "test", "production"].includes(mode))
    return invalid("NODE_ENV", "must be development, test, or production");
  let u: URL;
  if (!value) return invalid("DATABASE_URL", "is required");
  try {
    u = new URL(value);
  } catch {
    return invalid("DATABASE_URL", "must be a PostgreSQL URL");
  }
  try {
    if (/[<>]/.test(decodeURIComponent(u.username) + decodeURIComponent(u.password)))
      return invalid("DATABASE_URL", "must not contain template credentials");
  } catch {
    return invalid("DATABASE_URL", "must use valid encoded credentials");
  }
  if (
    !["postgres:", "postgresql:"].includes(u.protocol) ||
    !/^\/[\w-]+$/.test(u.pathname) ||
    !u.username ||
    !u.password ||
    u.hash ||
    u.hostname.endsWith(".invalid")
  )
    return invalid("DATABASE_URL", "must specify PostgreSQL credentials, host, and database");
  if (mode !== "production" && !localHost(u.hostname) && u.hostname !== "db")
    return invalid("DATABASE_URL", "must target a local database outside production");
  if (mode === "test" && !/(?:^|[_-])test(?:[_-]|$)/i.test(u.pathname.slice(1)))
    return invalid("DATABASE_URL", "must name a test database in test mode");
  return value;
};

export const readDeployment = (input: Input, cwd = process.cwd()) => {
  const mode = input.NODE_ENV ?? "development";
  if (!["development", "test", "production"].includes(mode))
    invalid("NODE_ENV", "must be development, test, or production");
  const prod = mode === "production",
    test = mode === "test";
  const integer = (key: string, fallback: number, min = 1, max = 2147483647) => {
    const value = input[key]?.trim() ? Number(input[key]) : fallback;
    if (!Number.isInteger(value) || value < min || value > max)
      return invalid(key, `must be an integer from ${min} to ${max}`);
    return value;
  };
  const id = input.DEPLOYMENT_ID ?? (test ? "product-test" : "");
  if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(id))
    invalid("DEPLOYMENT_ID", "must be a unique lowercase deployment identifier");
  const jwt = input.JWT_SECRET ?? "";
  if (jwt.length < (test ? 8 : 32) || (!test && /<|change.?me|test.?jwt|example/i.test(jwt)))
    invalid("JWT_SECRET", "must be a generated secret of at least 32 characters (8 in test mode)");
  const publicUrl = httpOrigin(
    input.PUBLIC_BASE_URL || input.QR_BASE_URL || (test ? "http://localhost:5173" : ""),
    "PUBLIC_BASE_URL",
    prod,
  );
  const qr = httpOrigin(input.QR_BASE_URL || publicUrl, "QR_BASE_URL", prod);
  if (qr !== publicUrl) invalid("QR_BASE_URL", "must match PUBLIC_BASE_URL");
  const cors = (input.CORS_ORIGIN || (test ? "http://localhost:5173" : ""))
    .split(",")
    .map((v) => httpOrigin(v, "CORS_ORIGIN", prod));
  if (!cors.includes(publicUrl)) invalid("CORS_ORIGIN", "must include PUBLIC_BASE_URL");
  const zone = input.SHOP_TIME_ZONE || "Asia/Bangkok";
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    invalid("SHOP_TIME_ZONE", "must be an IANA timezone");
  }
  const redis = input.REDIS_URL?.trim() || "";
  if (redis) {
    let u: URL;
    try {
      u = new URL(redis);
    } catch {
      return invalid("REDIS_URL", "must be a Redis URL");
    }
    if (
      !["redis:", "rediss:"].includes(u.protocol) ||
      u.hash ||
      u.search ||
      !["", "/", "/0"].includes(u.pathname) ||
      u.hostname.endsWith(".invalid") ||
      (!prod && !localHost(u.hostname) && u.hostname !== "redis")
    )
      invalid(
        "REDIS_URL",
        "must use a deployment Redis host and database 0 (local outside production)",
      );
  }
  const proxy = input.TRUST_PROXY ?? "false";
  if (!/^(false|[0-9]+)$/.test(proxy))
    invalid("TRUST_PROXY", "must be false or an explicit proxy hop count");
  const duration = (key: string, fallback: string) => {
    const v = input[key] || fallback;
    if (!/^\d+[smhd]$/.test(v) || parseInt(v, 10) === 0)
      return invalid(key, "must be a positive duration such as 7d");
    return v;
  };
  if (input.DEMO_MODE !== undefined && !["true", "false"].includes(input.DEMO_MODE))
    invalid("DEMO_MODE", "must be true or false");
  if (input.DEMO_HOSTED !== undefined && !["true", "false"].includes(input.DEMO_HOSTED))
    invalid("DEMO_HOSTED", "must be true or false");
  const configuration = {
    NODE_ENV: mode,
    DEMO_MODE: input.DEMO_MODE === "true",
    DEMO_HOSTED: input.DEMO_HOSTED === "true",
    DEMO_WORKSPACE_ID: input.DEMO_WORKSPACE_ID || "",
    DEMO_LAN_HOST: input.DEMO_LAN_HOST || "",
    DEMO_GATEWAY_SECRET: input.DEMO_GATEWAY_SECRET || "",
    DEMO_LEASE_FILE: input.DEMO_LEASE_FILE || "",
    DEPLOYMENT_ID: id,
    DATABASE_URL: readDatabaseUrl(input.DATABASE_URL, mode),
    HOST: input.HOST || (prod ? "0.0.0.0" : "127.0.0.1"),
    PORT: integer("PORT", 4000, 1, 65535),
    JWT_SECRET: jwt,
    JWT_EXPIRES_IN: duration("JWT_EXPIRES_IN", "7d"),
    JWT_REMEMBER_EXPIRES_IN: duration("JWT_REMEMBER_EXPIRES_IN", "365d"),
    BCRYPT_SALT_ROUNDS: integer("BCRYPT_SALT_ROUNDS", 10, 4, 16),
    TRUST_PROXY: proxy,
    CORS_ORIGIN: [...new Set(cors)].join(","),
    PUBLIC_BASE_URL: publicUrl,
    QR_BASE_URL: qr,
    SHOP_TIME_ZONE: zone,
    UPLOAD_DIR: path.resolve(cwd, input.UPLOAD_DIR || "public/uploads"),
    REDIS_URL: redis,
    DASHBOARD_CACHE_TTL_SECONDS: integer("DASHBOARD_CACHE_TTL_SECONDS", 30),
    MENU_CACHE_TTL_SECONDS: integer("MENU_CACHE_TTL_SECONDS", 600),
    MENU_CACHE_RESTAURANT_ID: input.MENU_CACHE_RESTAURANT_ID || id,
    MENU_CACHE_BRANCH_ID: input.MENU_CACHE_BRANCH_ID || "main",
    PRINT_BRANCH_ID: input.PRINT_BRANCH_ID || id,
    KITCHEN_PRINTER_ID: input.KITCHEN_PRINTER_ID || "kitchen",
    PRINT_JOB_MAX_ATTEMPTS: integer("PRINT_JOB_MAX_ATTEMPTS", 3),
    PRINT_JOB_BATCH_SIZE: integer("PRINT_JOB_BATCH_SIZE", 20, 1, 100),
    ORDER_IDEMPOTENCY_IN_PROGRESS_TIMEOUT_SECONDS: integer(
      "ORDER_IDEMPOTENCY_IN_PROGRESS_TIMEOUT_SECONDS",
      120,
    ),
  };
  if (configuration.DEMO_MODE) assertDemoTarget(configuration, cwd);
  else if (
    new URL(configuration.DATABASE_URL).pathname === `/${DEMO_DATABASE}` ||
    new URL(configuration.DATABASE_URL).pathname === `/${HOSTED_DEMO_DATABASE}` ||
    configuration.DEMO_HOSTED ||
    id === "pos-platform-hosted-demo" ||
    id === "pos-platform-demo" ||
    id.startsWith("visitor-") ||
    new URL(configuration.DATABASE_URL).pathname.startsWith("/pos_ws_") ||
    configuration.DEMO_WORKSPACE_ID ||
    configuration.DEMO_GATEWAY_SECRET ||
    configuration.DEMO_LEASE_FILE ||
    configuration.DEMO_LAN_HOST
  )
    invalid("DEMO_MODE", "must be enabled for the reserved demo database and deployment");
  for (const key of ["STRIPE_SANDBOX_ENABLED", "STRIPE_SANDBOX_PROMPTPAY"])
    if (input[key] !== undefined && !["true", "false"].includes(input[key]!))
      invalid(key, "must be true or false");
  const enabled = input.STRIPE_SANDBOX_ENABLED === "true";
  const secret = input.STRIPE_SANDBOX_SECRET_KEY?.trim() || "";
  const webhook = input.STRIPE_SANDBOX_WEBHOOK_SECRET?.trim() || "";
  if (enabled) {
    const demo =
      configuration.DEMO_MODE &&
      !configuration.DEMO_HOSTED &&
      !configuration.DEMO_WORKSPACE_ID &&
      !configuration.DEMO_LAN_HOST;
    const db = new URL(configuration.DATABASE_URL);
    if (
      prod ||
      !(demo || (test && db.host === "127.0.0.1:55433" && db.pathname === "/pos_platform_test"))
    )
      invalid(
        "STRIPE_SANDBOX_ENABLED",
        "requires the isolated local demo or product test database",
      );
    if (!/^sk_test_[a-zA-Z0-9]+$/.test(secret))
      invalid("STRIPE_SANDBOX_SECRET_KEY", "requires a sandbox key");
    if (!/^whsec_[a-zA-Z0-9]+$/.test(webhook))
      invalid("STRIPE_SANDBOX_WEBHOOK_SECRET", "requires a signing secret");
  }
  return {
    ...configuration,
    stripe: enabled
      ? {
          secret,
          webhook,
          promptPay: input.STRIPE_SANDBOX_PROMPTPAY === "true",
        }
      : null,
  };
};
