import path from "node:path";
import { isIP } from "node:net";

export const DEMO_OWNER = "pos-platform-demo-v1";
export const DEMO_LOCK = 1950448125;
export const DEMO_DATABASE = "pos_platform_demo";
export const HOSTED_DEMO_DATABASE = "pos_platform_hosted_demo";
export const RENDER_DEMO_DATABASE = "pos_platform_render_demo";

export function assertDemoTarget(
  input: {
    NODE_ENV?: string;
    DEPLOYMENT_ID?: string;
    DATABASE_URL?: string;
    DEMO_MODE?: boolean | string;
    DEMO_HOSTED?: boolean | string;
    DEMO_RENDER?: boolean | string;
    RENDER?: string;
    RENDER_SERVICE_ID?: string;
    RENDER_EXTERNAL_URL?: string;
    HOST?: string;
    PORT?: number | string;
    UPLOAD_DIR?: string;
    PUBLIC_BASE_URL?: string;
    QR_BASE_URL?: string;
    CORS_ORIGIN?: string;
    REDIS_URL?: string;
    DEMO_WORKSPACE_ID?: string;
    DEMO_GATEWAY_SECRET?: string;
    DEMO_LEASE_FILE?: string;
    DEMO_LAN_HOST?: string;
  },
  cwd = process.cwd(),
) {
  const refuse = (): never => {
    throw new Error(
      "Refusing demo operation: use the dedicated local demo configuration and database.",
    );
  };
  let url: URL;
  try {
    url = new URL(input.DATABASE_URL || "");
  } catch {
    return refuse();
  }
  if ([true, "true"].includes(input.DEMO_RENDER!)) {
    let origin: URL;
    try {
      origin = new URL(input.PUBLIC_BASE_URL || "");
    } catch {
      return refuse();
    }
    if (
      input.NODE_ENV !== "production" ||
      ![true, "true"].includes(input.DEMO_MODE!) ||
      ![true, "true"].includes(input.DEMO_HOSTED!) ||
      input.DEPLOYMENT_ID !== "pos-platform-render-demo" ||
      input.RENDER !== "true" ||
      !/^srv-[a-z0-9]+$/.test(input.RENDER_SERVICE_ID || "") ||
      input.RENDER_EXTERNAL_URL !== origin.origin ||
      origin.origin !== input.PUBLIC_BASE_URL ||
      origin.protocol !== "https:" ||
      !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.onrender\.com$/.test(origin.hostname) ||
      input.HOST !== "127.0.0.1" ||
      Number(input.PORT) !== 4000 ||
      url.protocol !== "postgresql:" ||
      !/^dpg-[a-z0-9]+-a(?:\.[a-z0-9-]+-postgres\.render\.com)?$/.test(url.hostname) ||
      !["", "5432"].includes(url.port) ||
      url.pathname !== `/${RENDER_DEMO_DATABASE}` ||
      url.username !== "pos_render_demo" ||
      !/^[a-f0-9]{64}$/.test(url.password) ||
      !["", "?sslmode=require"].includes(url.search) ||
      url.hash ||
      input.QR_BASE_URL !== origin.origin ||
      input.CORS_ORIGIN !== origin.origin ||
      path.resolve(cwd, input.UPLOAD_DIR || "") !== "/app/demo/uploads" ||
      input.REDIS_URL ||
      input.DEMO_WORKSPACE_ID ||
      input.DEMO_GATEWAY_SECRET ||
      input.DEMO_LEASE_FILE ||
      input.DEMO_LAN_HOST
    )
      refuse();
    return { database: RENDER_DEMO_DATABASE, workspace: "" };
  }
  const workspace = input.DEMO_WORKSPACE_ID || "";
  const lan = input.DEMO_LAN_HOST || "";
  if (
    lan &&
    (workspace ||
      [true, "true"].includes(input.DEMO_HOSTED!) ||
      isIP(lan) !== 4 ||
      !/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(lan))
  )
    refuse();
  if ([true, "true"].includes(input.DEMO_HOSTED!)) {
    let origin: URL;
    try {
      origin = new URL(input.PUBLIC_BASE_URL || "");
    } catch {
      return refuse();
    }
    if (
      input.NODE_ENV !== "production" ||
      ![true, "true"].includes(input.DEMO_MODE!) ||
      input.DEPLOYMENT_ID !== "pos-platform-hosted-demo" ||
      input.HOST !== "0.0.0.0" ||
      Number(input.PORT) !== 4000 ||
      url.protocol !== "postgresql:" ||
      url.hostname !== "demo-db" ||
      url.port !== "5432" ||
      url.pathname !== `/${HOSTED_DEMO_DATABASE}` ||
      url.username !== "pos_hosted_demo" ||
      !/^[a-f0-9]{64}$/.test(url.password) ||
      url.search ||
      url.hash ||
      origin.protocol !== "https:" ||
      origin.origin !== input.PUBLIC_BASE_URL ||
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin.hostname) ||
      origin.hostname.endsWith(".invalid") ||
      origin.hostname.startsWith("example.") ||
      input.QR_BASE_URL !== origin.origin ||
      input.CORS_ORIGIN !== origin.origin ||
      path.resolve(cwd, input.UPLOAD_DIR || "") !== "/app/demo/uploads" ||
      input.REDIS_URL ||
      workspace ||
      input.DEMO_GATEWAY_SECRET ||
      input.DEMO_LEASE_FILE
    )
      refuse();
    return { database: HOSTED_DEMO_DATABASE, workspace: "" };
  }
  const slot = Number(input.PORT) - 4200;
  const database = workspace ? `pos_ws_${workspace}` : DEMO_DATABASE;
  const publicUrl = workspace
    ? `http://127.0.0.1:${5200 + slot}`
    : `http://${lan || "127.0.0.1"}:5175`;
  if (
    workspace &&
    (!/^[a-f0-9]{32}$/.test(workspace) ||
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot > 3 ||
      !/^[a-f0-9]{64}$/.test(input.DEMO_GATEWAY_SECRET || "") ||
      path.resolve(cwd, input.DEMO_LEASE_FILE || "") !==
        path.resolve(cwd, `../.local/visitor-demo/workspaces/${workspace}/lease.json`))
  )
    refuse();
  if (!workspace && (input.DEMO_GATEWAY_SECRET || input.DEMO_LEASE_FILE)) refuse();
  if (
    input.NODE_ENV !== "development" ||
    input.DEPLOYMENT_ID !== (workspace ? `visitor-${workspace}` : "pos-platform-demo") ||
    ![true, "true"].includes(input.DEMO_MODE!) ||
    input.HOST !== (lan || "127.0.0.1") ||
    (!workspace && Number(input.PORT) !== 4002) ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.port !== (workspace ? "55435" : "55434") ||
    url.pathname !== `/${database}` ||
    url.username !== (workspace ? database : "pos_demo") ||
    !url.password ||
    url.search ||
    url.hash ||
    Boolean(input.REDIS_URL) ||
    input.PUBLIC_BASE_URL !== publicUrl ||
    input.QR_BASE_URL !== input.PUBLIC_BASE_URL ||
    input.CORS_ORIGIN !==
      (workspace
        ? publicUrl
        : `http://127.0.0.1:5175,http://localhost:5175${lan ? `,${publicUrl}` : ""}`) ||
    path.resolve(cwd, input.UPLOAD_DIR || "") !==
      path.resolve(
        cwd,
        workspace
          ? `../.local/visitor-demo/workspaces/${workspace}/uploads`
          : "../.local/demo-uploads",
      )
  )
    refuse();
  return { database, workspace };
}
