import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serialize = (values) =>
  Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n") + "\n";
export function demoConfiguration() {
  const password = randomBytes(32).toString("hex");
  return {
    ".env.demo.local": serialize({ POSTGRES_PASSWORD: password }),
    "backend_pos/.env.demo": serialize({
      NODE_ENV: "development",
      DEMO_MODE: "true",
      DEPLOYMENT_ID: "pos-platform-demo",
      HOST: "127.0.0.1",
      PORT: "4002",
      DATABASE_URL: `postgresql://pos_demo:${password}@127.0.0.1:55434/pos_platform_demo`,
      JWT_SECRET: randomBytes(32).toString("hex"),
      PUBLIC_BASE_URL: "http://127.0.0.1:5175",
      QR_BASE_URL: "http://127.0.0.1:5175",
      CORS_ORIGIN: "http://127.0.0.1:5175,http://localhost:5175",
      SHOP_TIME_ZONE: "Asia/Bangkok",
      TRUST_PROXY: "false",
      UPLOAD_DIR: "../.local/demo-uploads",
      REDIS_URL: "",
      BCRYPT_SALT_ROUNDS: "10",
    }),
    "frontend_pos/.env.demo.local": serialize({
      VITE_DEPLOYMENT_MODE: "local",
      VITE_DEMO_MODE: "true",
      VITE_DEPLOYMENT_ID: "pos-platform-demo",
      VITE_API_BASE_URL: "http://127.0.0.1:4002",
      VITE_SOCKET_URL: "http://127.0.0.1:4002",
      VITE_CUSTOMER_BASE_URL: "http://127.0.0.1:5175",
      VITE_ADMIN_HOST: "localhost",
      VITE_FORCE_ADMIN: "false",
      VITE_PUBLIC_INDEXING: "false",
      VITE_DEV_HOST: "127.0.0.1",
      VITE_PUBLIC_SHOPS: JSON.stringify([
        { id: "main", label: "Demo shop", apiUrl: "http://127.0.0.1:4002" },
      ]),
      VITE_PUBLIC_DEFAULT_SHOP: "main",
    }),
  };
}
if (resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  const files = demoConfiguration();
  for (const name of Object.keys(files))
    if (existsSync(resolve(root, name)))
      throw new Error(`Refusing to overwrite ${name}. Existing configuration is preserved.`);
  for (const [name, content] of Object.entries(files))
    writeFileSync(resolve(root, name), content, { flag: "wx", mode: 0o600 });
  console.log(
    "Created three ignored demo configuration files with generated infrastructure secrets. No secrets printed.",
  );
  console.log(
    "Demo customer: http://127.0.0.1:5175 · Staff: http://localhost:5175/login · API: http://127.0.0.1:4002",
  );
}
