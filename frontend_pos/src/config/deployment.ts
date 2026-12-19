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
  // Each entry browses a separate deployment. It does not provide tenant isolation.
  let entries: unknown = [{ id: "main", label: "Our shop", apiUrl }];
  if (text(input, "VITE_PUBLIC_SHOPS")) {
    try {
      entries = JSON.parse(text(input, "VITE_PUBLIC_SHOPS"));
    } catch {
      invalid("VITE_PUBLIC_SHOPS", "must be a JSON array");
    }
  }
  if (!Array.isArray(entries) || !entries.length || entries.length > 20)
    invalid("VITE_PUBLIC_SHOPS", "must contain 1 to 20 shop deployments");
  const seen = new Set<string>();
  const catalogue = (entries as unknown[]).map((entry) => {
    if (!entry || typeof entry !== "object")
      return invalid("VITE_PUBLIC_SHOPS", "has an invalid entry");
    const item = entry as Input;
    const shopId = text(item, "id"),
      label = text(item, "label");
    if (
      !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(shopId) ||
      seen.has(shopId) ||
      !label ||
      label.length > 120
    )
      return invalid(
        "VITE_PUBLIC_SHOPS",
        "requires unique IDs and nonblank labels up to 120 characters",
      );
    seen.add(shopId);
    return { id: shopId, label, apiUrl: origin(text(item, "apiUrl"), "VITE_PUBLIC_SHOPS.apiUrl") };
  });
  const defaultShop = text(input, "VITE_PUBLIC_DEFAULT_SHOP") || catalogue[0]!.id;
  if (!seen.has(defaultShop))
    invalid("VITE_PUBLIC_DEFAULT_SHOP", "must match a configured shop ID");
  const demoSetting = text(input, "VITE_DEMO_MODE") || "false";
  if (!["true", "false"].includes(demoSetting)) invalid("VITE_DEMO_MODE", "must be true or false");
  const demoMode = demoSetting === "true";
  const renderSetting = text(input, "VITE_DEMO_RENDER") || "false";
  if (!["true", "false"].includes(renderSetting))
    invalid("VITE_DEMO_RENDER", "must be true or false");
  const renderDemo = renderSetting === "true";
  const hostedSetting = text(input, "VITE_DEMO_HOSTED") || "false";
  if (!["true", "false"].includes(hostedSetting))
    invalid("VITE_DEMO_HOSTED", "must be true or false");
  const hostedDemo = hostedSetting === "true";
  if (
    hostedDemo &&
    (!demoMode ||
      mode !== "production" ||
      id !== (renderDemo ? "pos-platform-render-demo" : "pos-platform-hosted-demo") ||
      apiUrl !== publicUrl ||
      socketUrl !== publicUrl ||
      adminHost ||
      catalogue.length !== 1 ||
      catalogue[0]!.apiUrl !== publicUrl ||
      text(input, "VITE_DEMO_WORKSPACE_ID"))
  )
    invalid("VITE_DEMO_HOSTED", "requires the isolated same-origin HTTPS demo");
  if (
    renderDemo &&
    (!hostedDemo || !/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.onrender\.com$/.test(publicUrl))
  )
    invalid("VITE_DEMO_RENDER", "requires its same-origin Render hosted demo");
  if (!renderDemo && id === "pos-platform-render-demo")
    invalid("VITE_DEMO_RENDER", "is required for the Render demo deployment");
  if (!hostedDemo && id === "pos-platform-hosted-demo")
    invalid("VITE_DEMO_HOSTED", "is required for the hosted demo deployment");
  const workspaceId = text(input, "VITE_DEMO_WORKSPACE_ID");
  const demoLanHost = text(input, "VITE_DEMO_LAN_HOST");
  if (
    demoLanHost &&
    (!demoMode ||
      hostedDemo ||
      workspaceId ||
      mode !== "local" ||
      !localHost(demoLanHost) ||
      !/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(demoLanHost))
  )
    invalid("VITE_DEMO_LAN_HOST", "requires a private IPv4 address for the local demo");
  if (workspaceId) {
    const port = Number(new URL(publicUrl).port);
    if (
      !/^[a-f0-9]{32}$/.test(workspaceId) ||
      !demoMode ||
      mode !== "local" ||
      id !== `visitor-${workspaceId}` ||
      !Number.isInteger(port) ||
      port < 5200 ||
      port > 5203 ||
      publicUrl !== `http://127.0.0.1:${port}` ||
      apiUrl !== publicUrl ||
      socketUrl !== publicUrl ||
      catalogue.length !== 1 ||
      catalogue[0]!.apiUrl !== publicUrl ||
      adminHost
    )
      invalid("VITE_DEMO_WORKSPACE_ID", "requires its private local workspace origin");
  } else if (
    id.startsWith("visitor-") ||
    (Number(new URL(apiUrl).port) >= 5200 && Number(new URL(apiUrl).port) <= 5203)
  )
    invalid("VITE_DEMO_WORKSPACE_ID", "is required for reserved visitor deployments");
  if (
    !demoMode &&
    (id === "pos-platform-demo" ||
      apiUrl === "http://127.0.0.1:4002" ||
      publicUrl === "http://127.0.0.1:5175")
  )
    invalid("VITE_DEMO_MODE", "must be enabled for the reserved demo deployment and URLs");
  if (
    demoMode &&
    !hostedDemo &&
    !workspaceId &&
    (mode !== "local" ||
      id !== "pos-platform-demo" ||
      apiUrl !== `http://${demoLanHost || "127.0.0.1"}:4002` ||
      socketUrl !== apiUrl ||
      publicUrl !== `http://${demoLanHost || "127.0.0.1"}:5175` ||
      catalogue.some((shop) => shop.apiUrl !== apiUrl))
  )
    invalid("VITE_DEMO_MODE", "requires the dedicated local demo URLs and deployment");
  return {
    id,
    mode,
    apiUrl,
    socketUrl,
    publicUrl,
    adminHost,
    catalogue,
    defaultShop,
    demoMode,
    hostedDemo,
    renderDemo,
    workspaceId,
    publicIndexing:
      !demoMode && mode === "production" && text(input, "VITE_PUBLIC_INDEXING") === "true",
  };
};
