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
  if (
    input.NODE_ENV !== "development" ||
    input.DEPLOYMENT_ID !== "pos-platform-demo" ||
    ![true, "true"].includes(input.DEMO_MODE!) ||
    input.HOST !== "127.0.0.1" ||
    Number(input.PORT) !== 4002 ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.port !== "55434" ||
    url.pathname !== `/${DEMO_DATABASE}` ||
    url.username !== "pos_demo" ||
    !url.password ||
    url.search ||
    url.hash ||
    Boolean(input.REDIS_URL) ||
    input.PUBLIC_BASE_URL !== "http://127.0.0.1:5175" ||
    input.QR_BASE_URL !== input.PUBLIC_BASE_URL ||
    input.CORS_ORIGIN !== "http://127.0.0.1:5175,http://localhost:5175" ||
    path.resolve(cwd, input.UPLOAD_DIR || "") !== path.resolve(cwd, "../.local/demo-uploads")
  )
    refuse();
}
