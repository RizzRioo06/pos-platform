import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const secret = () => randomBytes(32).toString("hex");
const serialize = (values) =>
  Object.entries(values)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n") + "\n";

export function localConfiguration() {
  const password = secret(),
    jwt = secret(),
    testPassword = secret();
  const common = {
    NODE_ENV: "development",
    DEPLOYMENT_ID: "pos-platform-local",
    HOST: "127.0.0.1",
    PORT: "4000",
    DATABASE_URL: `postgresql://pos_local:${password}@127.0.0.1:55432/pos_local`,
    JWT_SECRET: jwt,
    PUBLIC_BASE_URL: "http://127.0.0.1:5173",
    QR_BASE_URL: "http://127.0.0.1:5173",
    CORS_ORIGIN: "http://127.0.0.1:5173,http://localhost:5173",
    TRUST_PROXY: "false",
    SHOP_TIME_ZONE: "Asia/Bangkok",
    REDIS_URL: "",
    SEED_DEMO_OPERATIONAL_DATA: "false",
  };
  const test = {
    ...common,
    NODE_ENV: "test",
    DEPLOYMENT_ID: "pos-platform-test",
    PORT: "4010",
    DATABASE_URL: `postgresql://pos_test:${testPassword}@127.0.0.1:55433/pos_platform_test`,
    JWT_SECRET: secret(),
    BCRYPT_SALT_ROUNDS: "4",
    UPLOAD_DIR: "../.local/test-uploads",
  };
  return {
    ".env.local": serialize({
      ...common,
      HOST: "0.0.0.0",
      DATABASE_URL: `postgresql://pos_local:${password}@db:5432/pos_local`,
      POSTGRES_DB: "pos_local",
      POSTGRES_USER: "pos_local",
      POSTGRES_PASSWORD: password,
      POSTGRES_PORT: "55432",
      FRONTEND_PORT: "5173",
      VITE_DEPLOYMENT_MODE: "local",
      VITE_DEPLOYMENT_ID: common.DEPLOYMENT_ID,
      VITE_API_BASE_URL: "http://127.0.0.1:4000",
      VITE_SOCKET_URL: "http://127.0.0.1:4000",
      VITE_CUSTOMER_BASE_URL: common.PUBLIC_BASE_URL,
      VITE_ADMIN_HOST: "localhost",
      VITE_PUBLIC_INDEXING: "false",
    }),
    "backend_pos/.env": serialize({
      ...common,
      UPLOAD_DIR: "../.local/uploads",
      ADMIN_EMAIL: "admin@example.invalid",
      ADMIN_PASSWORD: secret(),
      WAITER_EMAIL: "waiter@example.invalid",
      WAITER_PASSWORD: secret(),
    }),
    "frontend_pos/.env.local": serialize({
      VITE_DEPLOYMENT_MODE: "local",
      VITE_DEPLOYMENT_ID: common.DEPLOYMENT_ID,
      VITE_API_BASE_URL: "http://127.0.0.1:4000",
      VITE_SOCKET_URL: "http://127.0.0.1:4000",
      VITE_CUSTOMER_BASE_URL: common.PUBLIC_BASE_URL,
      VITE_ADMIN_HOST: "localhost",
      VITE_FORCE_ADMIN: "false",
      VITE_PUBLIC_INDEXING: "false",
      VITE_DEV_HOST: "127.0.0.1",
    }),
    "backend_pos/.env.test": serialize(test),
    ".env.test.local": serialize({
      POSTGRES_DB: "pos_platform_test",
      POSTGRES_USER: "pos_test",
      POSTGRES_PASSWORD: testPassword,
      POSTGRES_PORT: "55433",
    }),
  };
}

if (resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  const files = localConfiguration();
  for (const relative of Object.keys(files)) {
    if (existsSync(resolve(root, relative)))
      throw new Error(
        `Refusing to overwrite ${relative}; keep or remove your existing local configuration manually.`,
      );
  }
  for (const [relative, content] of Object.entries(files)) {
    const target = resolve(root, relative);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, { flag: "wx", mode: 0o600 });
  }
  console.log(
    "Created five ignored local configuration files with generated secrets. No credentials printed.",
  );
  console.log(
    "Customer URL: http://127.0.0.1:5173 · Staff URL: http://localhost:5173 · API: http://127.0.0.1:4000",
  );
}
