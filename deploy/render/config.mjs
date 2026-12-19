import { createHash } from "node:crypto";

export const DATABASE = "pos_platform_render_demo";
export const APP_ROLE = "pos_render_demo";
export const OWNER_ROLE = "pos_render_owner";
export const BUILD_ORIGIN = "https://pos-platform-demo.onrender.com";
const fail = () => {
  throw new Error(
    "Render demo configuration refused. Use a new dedicated free demo service/database and its generated secrets.",
  );
};
export function renderConfiguration(input) {
  let origin, owner;
  try {
    origin = new URL(input.RENDER_EXTERNAL_URL || "");
    owner = new URL(input.RENDER_DATABASE_URL || "");
  } catch {
    return fail();
  }
  if (
    input.RENDER !== "true" ||
    !/^srv-[a-z0-9]+$/.test(input.RENDER_SERVICE_ID || "") ||
    origin.origin !== input.RENDER_EXTERNAL_URL ||
    !/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.onrender\.com$/.test(origin.origin) ||
    owner.protocol !== "postgresql:" ||
    !/^dpg-[a-z0-9]+-a(?:\.[a-z0-9-]+-postgres\.render\.com)?$/.test(owner.hostname) ||
    !["", "5432"].includes(owner.port) ||
    owner.pathname !== `/${DATABASE}` ||
    owner.username !== OWNER_ROLE ||
    !owner.password ||
    !["", "?sslmode=require"].includes(owner.search) ||
    owner.hash ||
    !/^\d+$/.test(String(input.PORT || "10000")) ||
    Number(input.PORT || 10000) < 1024 ||
    Number(input.PORT || 10000) > 65535 ||
    Number(input.PORT) === 4000
  )
    fail();
  const keys = ["JWT_SECRET", "DEMO_APP_DB_SECRET", "DEMO_COOKIE_SECRET", "DEMO_ACCESS_PASSWORD"];
  if (
    keys.some(
      (key) =>
        typeof input[key] !== "string" || input[key].length < 32 || /[<>\s]/.test(input[key]),
    ) ||
    new Set(keys.map((key) => input[key])).size !== keys.length
  )
    fail();
  const password = createHash("sha256").update(input.DEMO_APP_DB_SECRET).digest("hex");
  const app = new URL(owner);
  app.username = APP_ROLE;
  app.password = password;
  return {
    origin: origin.origin,
    ownerUrl: owner.href,
    appUrl: app.href,
    appPassword: password,
    port: Number(input.PORT || 10000),
    accessPassword: input.DEMO_ACCESS_PASSWORD,
    cookieSecret: createHash("sha256").update(input.DEMO_COOKIE_SECRET).digest("hex"),
    apiEnv: {
      NODE_ENV: "production",
      DEMO_MODE: "true",
      DEMO_HOSTED: "true",
      DEMO_RENDER: "true",
      DEPLOYMENT_ID: "pos-platform-render-demo",
      HOST: "127.0.0.1",
      PORT: "4000",
      DATABASE_URL: app.href,
      JWT_SECRET: input.JWT_SECRET,
      JWT_EXPIRES_IN: "12h",
      JWT_REMEMBER_EXPIRES_IN: "1d",
      PUBLIC_BASE_URL: origin.origin,
      QR_BASE_URL: origin.origin,
      CORS_ORIGIN: origin.origin,
      SHOP_TIME_ZONE: "Asia/Bangkok",
      UPLOAD_DIR: "/app/demo/uploads",
      TRUST_PROXY: "1",
      REDIS_URL: "",
      RENDER: "true",
      RENDER_SERVICE_ID: input.RENDER_SERVICE_ID,
      RENDER_EXTERNAL_URL: origin.origin,
    },
  };
}
export function frontendConfiguration(origin) {
  return {
    VITE_DEPLOYMENT_MODE: "production",
    VITE_DEPLOYMENT_ID: "pos-platform-render-demo",
    VITE_DEMO_MODE: "true",
    VITE_DEMO_HOSTED: "true",
    VITE_DEMO_RENDER: "true",
    VITE_API_BASE_URL: origin,
    VITE_SOCKET_URL: origin,
    VITE_CUSTOMER_BASE_URL: origin,
    VITE_ADMIN_HOST: "",
    VITE_PUBLIC_INDEXING: "false",
    VITE_PUBLIC_SHOPS: JSON.stringify([{ id: "main", label: "Demo shop", apiUrl: origin }]),
    VITE_PUBLIC_DEFAULT_SHOP: "main",
  };
}
export function injectDeployment(html, origin) {
  const data = JSON.stringify(frontendConfiguration(origin))
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
  if (!html.includes("</head>"))
    throw new Error("Render frontend build is missing its document head.");
  return html
    .replaceAll(BUILD_ORIGIN, origin)
    .replace(
      "</head>",
      `<script type="application/json" id="pos-render-deployment">${data}</script></head>`,
    );
}
