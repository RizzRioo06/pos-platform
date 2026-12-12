type Input = Record<string, unknown>;
const invalid = (key: string, rule: string): never => {
  throw new Error(`Invalid configuration: ${key} ${rule}`);
};
const text = (input: Input, key: string) =>
  typeof input[key] === "string" ? (input[key] as string).trim() : "";
const localHost = (host: string) => {
  if (host === "localhost" || host === "[::1]") return true;
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.split(".").some((v) => Number(v) > 255))
    return false;
  return /^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host);
};

export const readFrontendDeployment = (input: Input) => {
  const mode = text(input, "VITE_DEPLOYMENT_MODE");
  if (!["local", "production"].includes(mode))
    invalid("VITE_DEPLOYMENT_MODE", "must be local or production");
  const origin = (value: string, key: string) => {
    if (!value) return invalid(key, "is required");
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return invalid(key, "must be an HTTP(S) origin");
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      url.port === "0" ||
      url.hostname.endsWith(".invalid")
    )
      return invalid(key, "must be an origin without credentials, paths, or placeholders");
    if (mode === "production" && url.protocol !== "https:")
      return invalid(key, "must use HTTPS in production");
    if (mode === "local" && !localHost(url.hostname))
      return invalid(key, "must target a local host in local mode");
    return url.origin;
  };
  const id = text(input, "VITE_DEPLOYMENT_ID");
  if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(id))
    invalid("VITE_DEPLOYMENT_ID", "must be a unique lowercase deployment identifier");
  const apiUrl = origin(text(input, "VITE_API_BASE_URL"), "VITE_API_BASE_URL");
  const publicUrl = origin(text(input, "VITE_CUSTOMER_BASE_URL"), "VITE_CUSTOMER_BASE_URL");
  const socketUrl = origin(text(input, "VITE_SOCKET_URL") || apiUrl, "VITE_SOCKET_URL");
  const adminHost = text(input, "VITE_ADMIN_HOST").toLowerCase();
  if (adminHost && !/^[a-z0-9.-]+$/.test(adminHost))
    invalid("VITE_ADMIN_HOST", "must be a hostname without a scheme, port, or path");
  const catalogue = {
    mfu: origin(
      text(input, "VITE_PUBLIC_MENU_MFU_API_URL") || apiUrl,
      "VITE_PUBLIC_MENU_MFU_API_URL",
    ),
    cm: origin(text(input, "VITE_PUBLIC_MENU_CM_API_URL") || apiUrl, "VITE_PUBLIC_MENU_CM_API_URL"),
  };
  return {
    id,
    mode,
    apiUrl,
    socketUrl,
    publicUrl,
    adminHost,
    catalogue,
    publicIndexing: mode === "production" && text(input, "VITE_PUBLIC_INDEXING") === "true",
  };
};
