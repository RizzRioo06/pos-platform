import path from "node:path";

export const DEMO_OWNER = "pos-platform-demo-v1";
export const DEMO_LOCK = 1950448125;
export const DEMO_DATABASE = "pos_platform_demo";

export function assertDemoTarget(
  input: {
    NODE_ENV?: string;
    DEPLOYMENT_ID?: string;
    DATABASE_URL?: string;
    DEMO_MODE?: boolean | string;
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
  const workspace = input.DEMO_WORKSPACE_ID || "";
  const slot = Number(input.PORT) - 4200;
  const database = workspace ? `pos_ws_${workspace}` : DEMO_DATABASE;
  const publicUrl = workspace ? `http://127.0.0.1:${5200 + slot}` : "http://127.0.0.1:5175";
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
    input.HOST !== "127.0.0.1" ||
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
    input.CORS_ORIGIN !== (workspace ? publicUrl : "http://127.0.0.1:5175,http://localhost:5175") ||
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
